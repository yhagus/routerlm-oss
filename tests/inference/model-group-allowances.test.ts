import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import type { UsageLogSummary } from '@/usage/models/usage';
import { upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { createApiKey } from '@tests/support/api-keys';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertOpenAiChatModel } from '@tests/support/inference';
import { insertModelGroup } from '@tests/support/model-groups';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import type { ChatClient } from '@tests/support/chat-client';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');
const { startChatClient } = await import('@tests/support/chat-client');

const ADA = { email: 'ada@example.com', password: "ada's password" };
const PRICE_PER_MILLION_TOKENS = 1000;
const REPORTED_USAGE = { prompt_tokens: 120, completion_tokens: 40 };
const REQUEST_COST = 0.16;

describe('Model Allowances over Model Groups at inference (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let adaCookie: string;
  let smart: { modelId: string; providerId: string };
  let frontierGroupId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    usageQueue = app.get<Queue>(getQueueToken(USAGE_QUEUE));
    await usageQueue.obliterate({ force: true });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await untilUsageQueueIsDrained(usageQueue);
    await deleteAllUpstreamData(app, worker);
    await truncateTables(
      app,
      sql.raw('integrations, api_keys, model_groups, models, usage_logs'),
      worker,
    );
    smart = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    await db.update(upstreamModels).set({
      inputPrice: PRICE_PER_MILLION_TOKENS,
      outputPrice: PRICE_PER_MILLION_TOKENS,
      cacheReadPrice: PRICE_PER_MILLION_TOKENS,
    });
    frontierGroupId = await insertModelGroup(app, db, 'frontier', [smart.modelId]);
    await app.get(SnapshotService).changed();
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await upstream.close();
    await worker.close();
    await usageQueue.obliterate({ force: true });
    await chatClient.stop();
    await app.close();
  });

  function keyAllowingSmartAndItsGroup() {
    return createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.modelId],
      allowedModelGroupIds: [frontierGroupId],
    });
  }

  async function createAllowance(keyId: string, body: object): Promise<string> {
    const created = await request(app.getHttpServer())
      .post(`/api/api-keys/${keyId}/allowances`)
      .set('Cookie', adaCookie)
      .send(body)
      .expect(201);
    return created.body.id;
  }

  function chat(key: string) {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${key}`)
      .send({ model: 'smart', messages: [{ role: 'user', content: 'Hello' }] });
  }

  async function spend(key: string): Promise<void> {
    const answer: Record<string, unknown> = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({ kind: 'json', status: 200, body: { ...answer, usage: REPORTED_USAGE } });
    await chat(key).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
  }

  async function spentOf(keyId: string, allowanceId: string): Promise<number> {
    const listed = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', adaCookie)
      .expect(200);
    const key = listed.body.find((candidate: { id: string }) => candidate.id === keyId);
    return key.modelAllowances.find((allowance: { id: string }) => allowance.id === allowanceId)
      .spent;
  }

  async function usageLogsOf(keyId: string): Promise<UsageLogSummary[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/usage')
      .query({ apiKeyId: keyId })
      .set('Cookie', adaCookie)
      .expect(200);
    return listed.body.items;
  }

  it('charges a Model Group Allowance for a Model in that group and names it on the Usage Log', async () => {
    const { id, key } = await keyAllowingSmartAndItsGroup();
    const bundleId = await createAllowance(id, {
      label: 'Frontier bundle',
      modelGroupIds: [frontierGroupId],
      spendLimit: 0.2,
    });

    await spend(key);
    await spend(key);
    const refused = await chat(key).expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: bundleId,
    });
    expect(await spentOf(id, bundleId)).toBeCloseTo(2 * REQUEST_COST);
    expect(await usageLogsOf(id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          httpStatus: 200,
          modelAllowanceId: bundleId,
          modelAllowanceLabel: 'Frontier bundle',
        }),
      ]),
    );
  });

  it('charges the Model Allowance naming the Model directly over one reaching it through a group', async () => {
    const { id, key } = await keyAllowingSmartAndItsGroup();
    const bundleId = await createAllowance(id, {
      label: 'Frontier bundle',
      modelGroupIds: [frontierGroupId],
    });
    const directId = await createAllowance(id, { label: 'Smart pack', modelIds: [smart.modelId] });

    await spend(key);

    expect(await spentOf(id, directId)).toBeCloseTo(REQUEST_COST);
    expect(await spentOf(id, bundleId)).toBe(0);
    expect(await usageLogsOf(id)).toEqual([
      expect.objectContaining({ modelAllowanceId: directId, modelAllowanceLabel: 'Smart pack' }),
    ]);
  });
});
