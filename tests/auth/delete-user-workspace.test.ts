import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import {
  apiKeys,
  attempts,
  errorCaptures,
  integrations,
  modelGroups,
  models,
  providerAccounts,
  providers,
  routes,
  sessions,
  upstreamModels,
  usageLogs,
} from '@/db/schemas';
import { type FakeReply, FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import {
  addProviderAccount,
  insertApiKey,
  insertApiKeyOwnedBy,
  insertOpenAiChatModel,
} from '@tests/support/inference';
import {
  createTestApp,
  deleteAllUsers,
  type SignedInUser,
  setUpFirstUser,
  signInNewTenant,
} from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };
const GRACE_UPSTREAM_KEY = 'sk-grace-upstream-secret-5566';
const SUCCESS: FakeReply = {
  kind: 'json',
  status: 200,
  body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
};

describe('Deleting a User and their workspace (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let adaCookie: string;
  let grace: SignedInUser;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
    grace = await signInNewTenant(app, adaCookie, GRACE);
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  function deleteGrace() {
    return request(app.getHttpServer())
      .delete(`/api/users/${grace.id}`)
      .set('Cookie', adaCookie)
      .expect(204);
  }

  function chat(apiKey: string, model: string) {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send({ model, messages: [{ role: 'user', content: 'Hello' }] });
  }

  async function insertGracesHistory(): Promise<void> {
    const [{ id: usageLogId }] = await db
      .insert(usageLogs)
      .values({
        userId: grace.id,
        createdAt: new Date(),
        clientProtocol: 'openai-chat',
        isStreamed: false,
        httpStatus: 502,
        requestBytes: 1,
        responseBytes: 1,
        durationMs: 1,
        attemptCount: 1,
      })
      .returning({ id: usageLogs.id });
    const [{ id: attemptId }] = await db
      .insert(attempts)
      .values({ usageLogId, startedAt: new Date(), durationMs: 1 })
      .returning({ id: attempts.id });
    await db
      .insert(errorCaptures)
      .values({ usageLogId, attemptId, requestHeaders: {}, requestBody: '{}' });
  }

  it("deletes the User's workspace and keeps their Usage Logs, Attempts and Error Captures", async () => {
    const { providerId: globalProviderId } = await insertOpenAiChatModel(app, db, {
      modelName: 'shared',
      baseUrl: upstream.baseUrl,
    });
    await addProviderAccount(app, db, globalProviderId, {
      key: GRACE_UPSTREAM_KEY,
      priority: 1,
      userId: grace.id,
    });
    await insertOpenAiChatModel(app, db, {
      modelName: 'private',
      baseUrl: upstream.baseUrl,
      customOwnerId: grace.id,
    });
    await db.insert(modelGroups).values({ userId: grace.id, name: 'Team', slug: 'team' });
    await insertApiKeyOwnedBy(app, db, grace.id);
    await db
      .insert(integrations)
      .values({ userId: grace.id, name: 'Shop', keyId: 'shop', hash: 'hash-shop' });
    await insertGracesHistory();

    await deleteGrace();

    const owned = await Promise.all([
      db.select().from(sessions).where(eq(sessions.userId, grace.id)),
      db.select().from(providerAccounts).where(eq(providerAccounts.userId, grace.id)),
      db.select().from(providers).where(eq(providers.userId, grace.id)),
      db.select().from(upstreamModels).where(eq(upstreamModels.userId, grace.id)),
      db.select().from(models).where(eq(models.userId, grace.id)),
      db.select().from(modelGroups).where(eq(modelGroups.userId, grace.id)),
      db.select().from(routes).where(eq(routes.userId, grace.id)),
      db.select().from(apiKeys).where(eq(apiKeys.userId, grace.id)),
      db.select().from(integrations).where(eq(integrations.userId, grace.id)),
    ]);
    expect(owned.map((rows) => rows.length)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(await db.select().from(usageLogs).where(eq(usageLogs.userId, grace.id))).toHaveLength(1);
    expect(await db.select().from(attempts)).toHaveLength(1);
    expect(await db.select().from(errorCaptures)).toHaveLength(1);
    expect(
      await db.select().from(providers).where(eq(providers.id, globalProviderId)),
    ).toHaveLength(1);
  });

  it("refuses the deleted User's API Key at once and keeps serving everyone else", async () => {
    await insertOpenAiChatModel(app, db, { modelName: 'smart', baseUrl: upstream.baseUrl });
    const { key: adaKey } = await insertApiKey(app, db);
    await insertOpenAiChatModel(app, db, {
      modelName: 'private',
      baseUrl: upstream.baseUrl,
      customOwnerId: grace.id,
    });
    const { key: graceKey } = await insertApiKeyOwnedBy(app, db, grace.id);
    upstream.reply(SUCCESS);
    upstream.reply(SUCCESS);
    await chat(graceKey, 'private').expect(200);

    await deleteGrace();

    await chat(graceKey, 'private').expect(401);
    await chat(adaKey, 'smart').expect(200);
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', grace.cookie).expect(401);
  });
});
