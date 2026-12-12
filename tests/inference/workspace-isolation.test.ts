import type { NestNodeApplication } from '@nestjs/platform-node';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { grantDirectUpstreamAccess } from '@tests/support/direct-upstream';
import { type FakeReply, FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import {
  addProviderAccount,
  insertApiKeyOwnedBy,
  insertOpenAiChatModel,
  UPSTREAM_MODEL_ID,
} from '@tests/support/inference';
import { createTestApp } from '@tests/support/test-app';
import { deleteAllUpstreamData, insertRouteTo } from '@tests/support/upstream';
import { insertTenant, workspaceOwnerId } from '@tests/support/workspace-owner';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const SUCCESS: FakeReply = {
  kind: 'json',
  status: 200,
  body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
};
const GRACE_UPSTREAM_KEY = 'sk-grace-own-upstream-key-4321';

describe('Inference isolated per workspace (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let adaId: string;
  let graceId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    await workspaceOwnerId(app);
    adaId = await insertTenant(app, 'ada@example.com');
    graceId = await insertTenant(app, 'grace@example.com');
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  async function keyOf(userId: string): Promise<string> {
    const { key, id } = await insertApiKeyOwnedBy(app, db, userId);
    await grantDirectUpstreamAccess(app, db, id);
    return key;
  }

  async function insertCustomModel(ownerId: string, modelName: string, path: string) {
    await insertOpenAiChatModel(app, db, {
      modelName,
      baseUrl: `${upstream.baseUrl}/${path}`,
      customOwnerId: ownerId,
    });
  }

  function chat(apiKey: string, model: string) {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({ model, messages: [{ role: 'user', content: 'Hello' }] });
  }

  function reachedPaths(): string[] {
    return upstream.requests.map((received) => received.path.replace('/chat/completions', ''));
  }

  async function globalUpstreamModelId(): Promise<string> {
    const [upstreamModel] = await db
      .select({ id: upstreamModels.id })
      .from(upstreamModels)
      .where(
        and(eq(upstreamModels.upstreamModelId, UPSTREAM_MODEL_ID), isNull(upstreamModels.userId)),
      );
    return upstreamModel.id;
  }

  it("serves a Model name two tenants share through the key owner's own Route", async () => {
    await insertCustomModel(adaId, 'smart', 'ada');
    await insertCustomModel(graceId, 'smart', 'grace');
    upstream.reply(SUCCESS);
    upstream.reply(SUCCESS);

    await chat(await keyOf(graceId), 'smart').expect(200);
    await chat(await keyOf(adaId), 'smart').expect(200);

    expect(reachedPaths()).toEqual(['/v1/grace', '/v1/ada']);
  });

  it('answers model_not_found for a Model only another user has', async () => {
    await insertCustomModel(adaId, 'smart', 'ada');

    const response = await chat(await keyOf(graceId), 'smart').expect(404);

    expect(response.body.error.code).toBe('model_not_found');
    expect(upstream.requests).toEqual([]);
  });

  it("routes a global Upstream Model through the key owner's Provider Account only", async () => {
    const { providerId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    await addProviderAccount(app, db, providerId, {
      key: GRACE_UPSTREAM_KEY,
      priority: 1,
      userId: graceId,
    });
    await insertRouteTo(app, db, await globalUpstreamModelId(), 'smart', graceId);
    await app.get(SnapshotService).changed();
    upstream.reply(SUCCESS);

    await chat(await keyOf(graceId), 'smart').expect(200);

    expect(upstream.lastRequest.headers.authorization).toBe(`Bearer ${GRACE_UPSTREAM_KEY}`);
  });

  it("reaches a custom Provider slug two tenants share as the key owner's own", async () => {
    await insertCustomModel(adaId, 'private', 'ada');
    await insertCustomModel(graceId, 'private', 'grace');
    upstream.reply(SUCCESS);
    upstream.reply(SUCCESS);
    const directName = `upstream/acme-private/${UPSTREAM_MODEL_ID}`;

    await chat(await keyOf(graceId), directName).expect(200);
    await chat(await keyOf(adaId), directName).expect(200);

    expect(reachedPaths()).toEqual(['/v1/grace', '/v1/ada']);
  });

  it("never reaches another user's custom Upstream Model directly", async () => {
    await insertCustomModel(adaId, 'private', 'ada');

    const response = await chat(
      await keyOf(graceId),
      `upstream/acme-private/${UPSTREAM_MODEL_ID}`,
    ).expect(404);

    expect(response.body.error.code).toBe('model_not_found');
  });

  it('answers model_not_found for a global Upstream Model when only another user has a Provider Account for it', async () => {
    await insertOpenAiChatModel(app, db, { modelName: 'smart', baseUrl: upstream.baseUrl });

    const response = await chat(
      await keyOf(graceId),
      `upstream/acme-smart/${UPSTREAM_MODEL_ID}`,
    ).expect(404);

    expect(response.body.error.code).toBe('model_not_found');
  });
});
