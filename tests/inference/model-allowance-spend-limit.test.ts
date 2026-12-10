import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import type { UsageLogSummary } from '@/usage/models/usage';
import { apiKeyAllowances, upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { createApiKey } from '@tests/support/api-keys';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import {
  insertDashScopeImageModel,
  insertOpenAiChatModel,
  UPSTREAM_MODEL_ID,
} from '@tests/support/inference';
import { insertModelGroup } from '@tests/support/model-groups';
import { insertModelAllowance, setModelAllowanceSpent } from '@tests/support/model-allowances';
import {
  forgetModelAllowanceSpendLimitFlag,
  storedModelAllowanceSpendLimitFlag,
  storedSpendLimitFlag,
  writeModelAllowanceSpendLimitFlag,
} from '@tests/support/redis-state';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained, usageLogsQueuedBy } from '@tests/support/usage-queue';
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

describe('Model Allowance Spend Limits (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let adaCookie: string;
  let smart: { modelId: string; providerId: string };
  let fast: { modelId: string; providerId: string };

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
    fast = await insertOpenAiChatModel(app, db, { modelName: 'fast', baseUrl: upstream.baseUrl });
    await db.update(upstreamModels).set({
      inputPrice: PRICE_PER_MILLION_TOKENS,
      outputPrice: PRICE_PER_MILLION_TOKENS,
      cacheReadPrice: PRICE_PER_MILLION_TOKENS,
    });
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

  function newKey(options: object = {}) {
    return createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.modelId],
      ...options,
    });
  }

  function chat(key: string, model = 'smart', body: object = {}) {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${key}`)
      .send({ model, messages: [{ role: 'user', content: 'Hello' }], ...body });
  }

  function upstreamAnswers(): void {
    const answer: Record<string, unknown> = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({ kind: 'json', status: 200, body: { ...answer, usage: REPORTED_USAGE } });
  }

  async function spend(key: string, model = 'smart'): Promise<void> {
    upstreamAnswers();
    await chat(key, model).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function untilUpstreamReceived(count: number): Promise<void> {
    while (upstream.requests.length < count) {
      await sleep(10);
    }
  }

  async function allowancesOf(keyId: string) {
    const listed = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', adaCookie)
      .expect(200);
    return listed.body.find((key: { id: string }) => key.id === keyId).modelAllowances;
  }

  async function keySpentOf(keyId: string): Promise<number> {
    const listed = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', adaCookie)
      .expect(200);
    return listed.body.find((key: { id: string }) => key.id === keyId).spent;
  }

  async function spentOf(keyId: string, allowanceId: string): Promise<number> {
    const allowance = (await allowancesOf(keyId)).find(
      (candidate: { id: string }) => candidate.id === allowanceId,
    );
    return allowance.spent;
  }

  function createAllowance(keyId: string, body: object) {
    return request(app.getHttpServer())
      .post(`/api/api-keys/${keyId}/allowances`)
      .set('Cookie', adaCookie)
      .send(body);
  }

  function editAllowance(keyId: string, allowanceId: string, changes: object) {
    return request(app.getHttpServer())
      .patch(`/api/api-keys/${keyId}/allowances/${allowanceId}`)
      .set('Cookie', adaCookie)
      .send(changes)
      .expect(200);
  }

  function deleteAllowance(keyId: string, allowanceId: string) {
    return request(app.getHttpServer())
      .delete(`/api/api-keys/${keyId}/allowances/${allowanceId}`)
      .set('Cookie', adaCookie)
      .expect(204);
  }

  async function usageLogsOf(keyId: string): Promise<UsageLogSummary[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/usage')
      .query({ apiKeyId: keyId })
      .set('Cookie', adaCookie)
      .expect(200);
    return listed.body.items;
  }

  it('refuses a Model in a spent-out Model Allowance with 402 naming that Model Allowance', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      label: 'Package A',
      modelIds: [smart.modelId],
      spendLimit: 0.2,
    });

    await spend(key);
    await spend(key);
    const refused = await chat(key).expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: allowanceId,
    });
    expect(await spentOf(id, allowanceId)).toBeCloseTo(2 * REQUEST_COST);
    expect(await keySpentOf(id)).toBeCloseTo(2 * REQUEST_COST);
    expect(upstream.requests).toHaveLength(2);
    const logs = await usageLogsOf(id);
    expect(logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          httpStatus: 200,
          modelAllowanceId: allowanceId,
          modelAllowanceLabel: 'Package A',
        }),
        expect.objectContaining({
          httpStatus: 402,
          errorCode: 'model_allowance_spend_limit_reached',
          errorOrigin: 'client',
          modelAllowanceId: allowanceId,
          modelAllowanceLabel: 'Package A',
        }),
      ]),
    );
  });

  it('shares one Model Allowance Spend Limit across every Model it holds', async () => {
    const { id, key } = await newKey({ allowedModelIds: [smart.modelId, fast.modelId] });
    const shared = await insertModelAllowance(app, db, id, {
      label: 'Shared',
      modelIds: [smart.modelId, fast.modelId],
      spendLimit: 0.1,
    });

    await spend(key, 'smart');
    const refused = await chat(key, 'fast').expect(402);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: shared,
    });
    expect(await spentOf(id, shared)).toBeCloseTo(REQUEST_COST);
    expect(upstream.requests).toHaveLength(1);
  });

  it('keeps dedicated Model Allowances working when one of them runs out', async () => {
    const { id, key } = await newKey({ allowedModelIds: [smart.modelId, fast.modelId] });
    const smartAllowance = await insertModelAllowance(app, db, id, {
      label: 'DeepSeek',
      modelIds: [smart.modelId],
      spendLimit: 0.1,
    });
    const fastAllowance = await insertModelAllowance(app, db, id, {
      label: 'Kimi',
      modelIds: [fast.modelId],
      spendLimit: 1,
    });

    await spend(key, 'smart');
    await chat(key, 'smart').expect(402);
    await spend(key, 'fast');

    expect(await spentOf(id, smartAllowance)).toBeCloseTo(REQUEST_COST);
    expect(await spentOf(id, fastAllowance)).toBeCloseTo(REQUEST_COST);
    expect(upstream.requests).toHaveLength(2);
    const logs = await usageLogsOf(id);
    expect(logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelAllowanceId: smartAllowance,
          modelAllowanceLabel: 'DeepSeek',
        }),
        expect.objectContaining({ modelAllowanceId: fastAllowance, modelAllowanceLabel: 'Kimi' }),
      ]),
    );
  });

  it("still caps the key's total spend across its Model Allowances", async () => {
    const { id, key } = await newKey({
      allowedModelIds: [smart.modelId, fast.modelId],
      spendLimit: 0.2,
    });
    const smartAllowance = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 10,
    });
    const fastAllowance = await insertModelAllowance(app, db, id, {
      modelIds: [fast.modelId],
      spendLimit: 10,
    });

    await spend(key, 'smart');
    await spend(key, 'fast');
    const refused = await chat(key, 'smart').expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({ code: 'spend_limit_reached' });
    expect(refused.body.error.modelAllowanceId).toBeUndefined();
    expect(await keySpentOf(id)).toBeCloseTo(2 * REQUEST_COST);
    expect(await spentOf(id, smartAllowance)).toBeCloseTo(REQUEST_COST);
    expect(await spentOf(id, fastAllowance)).toBeCloseTo(REQUEST_COST);
    expect(upstream.requests).toHaveLength(2);
    const refusal = (await usageLogsOf(id)).find((log) => log.httpStatus === 402);
    expect(refusal).toMatchObject({
      errorCode: 'spend_limit_reached',
      errorOrigin: 'client',
      modelAllowanceId: null,
      modelAllowanceLabel: null,
    });
  });

  it('limits the bare Model Name and the group-prefixed name the same', async () => {
    const groupId = await insertModelGroup(app, db, 'fast', [smart.modelId]);
    const { id, key } = await newKey({ allowedModelGroupIds: [groupId] });
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 0.1,
    });

    await spend(key, 'fast/smart');
    const refused = await chat(key, 'smart').expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: allowanceId,
    });
    expect(upstream.requests).toHaveLength(1);
    const [logged] = await usageLogsOf(id);
    expect(logged).toMatchObject({ modelName: 'smart', modelAllowanceId: allowanceId });
  });

  it('leaves Direct Upstream Access and Models in no Model Allowance under the key limits alone', async () => {
    const directName = `upstream/acme-smart/${UPSTREAM_MODEL_ID}`;
    const { id, key } = await newKey({
      allowedModelIds: [smart.modelId, fast.modelId],
      directUpstreamAccess: true,
    });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 0.1,
    });

    await spend(key, 'smart');
    await chat(key, 'smart').expect(402);
    await spend(key, 'fast');
    upstreamAnswers();
    await chat(key, directName).expect(200);
    await untilUsageQueueIsDrained(usageQueue);

    const directLog = (await usageLogsOf(id)).find((log) => log.modelId === null);
    expect(directLog).toMatchObject({ modelAllowanceId: null, modelAllowanceLabel: null });

    await request(app.getHttpServer())
      .patch(`/api/api-keys/${id}`)
      .set('Cookie', adaCookie)
      .send({ spendLimit: 0.1 })
      .expect(200);
    const refusedDirect = await chat(key, directName).expect(402);
    const refusedModel = await chat(key, 'fast').expect(402);

    expect(refusedDirect.body.error).toMatchObject({ code: 'spend_limit_reached' });
    expect(refusedModel.body.error).toMatchObject({ code: 'spend_limit_reached' });
    expect(upstream.requests).toHaveLength(3);
  });

  it('lets a stream that starts under the Model Allowance finish past it', async () => {
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 0.1,
    });
    upstream.reply({ kind: 'stream', events: openAiChatFixture('upstream-stream-tool-call.sse') });

    const streamed = await chat(key, 'smart', { stream: true }).expect(200);
    await untilUsageQueueIsDrained(usageQueue);

    expect(streamed.text.trim().endsWith('data: [DONE]')).toBe(true);
    await chat(key, 'smart').expect(402);
  });

  it('keeps charging the Model Allowance that admitted a request when it changes mid-request', async () => {
    const { id, key } = await newKey({ allowedModelIds: [smart.modelId, fast.modelId] });
    const original = await insertModelAllowance(app, db, id, {
      label: 'Before',
      modelIds: [smart.modelId],
      spendLimit: 5,
    });
    let replacement = '';
    const answer: Record<string, unknown> = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({
      kind: 'json',
      status: 200,
      body: { ...answer, usage: REPORTED_USAGE },
      delayMs: 100,
      onReceived: async () => {
        await editAllowance(id, original, { label: 'After', modelIds: [fast.modelId] }).expect(200);
        const created = await createAllowance(id, {
          label: 'Replacement',
          modelIds: [smart.modelId],
          spendLimit: 0,
        }).expect(201);
        replacement = created.body.id;
      },
    });

    await chat(key, 'smart').expect(200);
    await untilUsageQueueIsDrained(usageQueue);

    const [logged] = await usageLogsOf(id);
    expect(logged).toMatchObject({ modelAllowanceId: original, modelAllowanceLabel: 'Before' });
    expect(await spentOf(id, original)).toBeCloseTo(REQUEST_COST);
    expect(await spentOf(id, replacement)).toBe(0);
    const refused = await chat(key, 'smart').expect(402);
    expect(refused.body.error).toMatchObject({ modelAllowanceId: replacement });
    await spend(key, 'fast');
    expect(await spentOf(id, original)).toBeCloseTo(2 * REQUEST_COST);
  });

  it('starts a newly added Model Allowance at 0 even when the key already spent on its Models', async () => {
    const { id, key } = await newKey();
    await spend(key);
    expect(await keySpentOf(id)).toBeCloseTo(REQUEST_COST);

    const created = await createAllowance(id, {
      label: 'New package',
      modelIds: [smart.modelId],
      spendLimit: 0.1,
    }).expect(201);
    const allowanceId = created.body.id;
    expect(created.body).toMatchObject({ spent: 0, spendLimit: 0.1 });

    await spend(key);
    expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
    await chat(key).expect(402);
  });

  it('lowers a Spend Limit below what it has spent at once, and raises it again', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 1,
    });
    await spend(key);

    const lowered = await editAllowance(id, allowanceId, { spendLimit: 0.1 }).expect(200);
    await chat(key).expect(402);
    const raised = await editAllowance(id, allowanceId, { spendLimit: 1 }).expect(200);
    await spend(key);

    expect(lowered.body).toMatchObject({ spendLimit: 0.1, spent: REQUEST_COST });
    expect(raised.body).toMatchObject({ spendLimit: 1, spent: REQUEST_COST });
    expect(await spentOf(id, allowanceId)).toBeCloseTo(2 * REQUEST_COST);
  });

  it('rebuilds a missing Spend Limit flag from Postgres instead of letting the request through', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 1,
    });
    await db.update(apiKeyAllowances).set({ spent: 5 }).where(eq(apiKeyAllowances.id, allowanceId));
    await forgetModelAllowanceSpendLimitFlag(app, allowanceId);

    await chat(key).expect(402);
    expect(await storedModelAllowanceSpendLimitFlag(app, allowanceId)).toBe('1');
  });

  it('recomputes a stale flag that says the Model Allowance is spent out', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 1,
    });
    await writeModelAllowanceSpendLimitFlag(app, allowanceId, '1');

    upstreamAnswers();
    await chat(key).expect(200);
  });

  it('snapshots the Model Allowance label a request was charged to, through rename and delete', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      label: 'Package A',
      modelIds: [smart.modelId],
      spendLimit: 1,
    });
    await spend(key);

    await editAllowance(id, allowanceId, { label: 'Package B' }).expect(200);
    await spend(key);
    await deleteAllowance(id, allowanceId).expect(204);

    const logs = await usageLogsOf(id);
    expect(logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          modelAllowanceId: allowanceId,
          modelAllowanceLabel: 'Package A',
        }),
        expect.objectContaining({
          modelAllowanceId: allowanceId,
          modelAllowanceLabel: 'Package B',
        }),
      ]),
    );
    const renamed = logs.find((log) => log.modelAllowanceLabel === 'Package B');
    if (renamed === undefined) throw new Error('the renamed usage log is missing');
    const detail = await request(app.getHttpServer())
      .get(`/api/usage/${renamed.id}`)
      .set('Cookie', adaCookie)
      .expect(200);
    expect(detail.body).toMatchObject({
      modelAllowanceId: allowanceId,
      modelAllowanceLabel: 'Package B',
    });
  });

  it('charges nothing for an unknown Cost and counts a retried job once', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 1,
    });
    const answer: Record<string, unknown> = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({ kind: 'json', status: 200, body: { ...answer, usage: undefined } });
    await chat(key).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
    expect(await spentOf(id, allowanceId)).toBe(0);

    upstreamAnswers();
    const [usageLog] = await usageLogsQueuedBy(usageQueue, () => chat(key).expect(200));
    await usageLog.deliverAgain();
    await untilUsageQueueIsDrained(usageQueue);

    expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
  });

  it('names the Model Allowance in every client Protocol it refuses', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      spendLimit: 0,
    });

    const messages = await chatClient
      .post('/v1/messages')
      .set('x-api-key', key)
      .send({ model: 'smart', max_tokens: 16, messages: [{ role: 'user', content: 'Hello' }] })
      .expect(402);
    const completions = await chat(key).expect(402);

    expect(messages.body.error).toMatchObject({
      type: 'billing_error',
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: allowanceId,
    });
    expect(completions.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: allowanceId,
    });
  });

  it('enforces the Model Allowance on media inference too', async () => {
    const painter = await insertDashScopeImageModel(app, db, {
      modelName: 'painter',
      baseUrl: `${upstream.origin}/api/v1`,
      pricePerImageBySize: { '1K': 0.04 },
    });
    const { id, key } = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [painter.modelId],
    });
    const allowanceId = await insertModelAllowance(app, db, id, {
      label: 'Art package',
      modelIds: [painter.modelId],
      spendLimit: 0.05,
    });
    await setModelAllowanceSpent(app, db, allowanceId, 0.05);

    const refused = await request(app.getHttpServer())
      .post('/v1/images/generations')
      .set('Authorization', `Bearer ${key}`)
      .send({ model: 'painter', prompt: 'A lighthouse' })
      .expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: allowanceId,
    });
    expect(upstream.requests).toEqual([]);
    const [logged] = await usageLogsOf(id);
    expect(logged).toMatchObject({
      clientProtocol: 'openai-images',
      errorCode: 'model_allowance_spend_limit_reached',
      errorOrigin: 'client',
      modelAllowanceId: allowanceId,
      modelAllowanceLabel: 'Art package',
    });
  });

  describe('spendLimitMode = fallback', () => {
    it('skips ApiKey.spendLimit and increments only allowance spent while the allowance has room', async () => {
      const { id, key } = await newKey({ spendLimit: 0, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: 1,
      });

      await spend(key);

      expect(await keySpentOf(id)).toBe(0);
      expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
      expect(await storedModelAllowanceSpendLimitFlag(app, allowanceId)).toBe('0');
      expect(await storedSpendLimitFlag(app, id)).toBeNull();
      const [logged] = await usageLogsOf(id);
      expect(logged).toMatchObject({
        httpStatus: 200,
        modelAllowanceId: allowanceId,
        modelAllowanceLabel: 'Smart pack',
      });
    });

    it('falls back to ApiKey.spendLimit when the matching allowance is exhausted and attributes Usage Log to null', async () => {
      const { id, key } = await newKey({ spendLimit: 1, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: REQUEST_COST,
      });

      await spend(key);
      expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
      expect(await keySpentOf(id)).toBe(0);

      await spend(key);
      expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
      expect(await keySpentOf(id)).toBeCloseTo(REQUEST_COST);
      const [fallbackLog, allowanceLog] = await usageLogsOf(id);
      expect(allowanceLog).toMatchObject({
        httpStatus: 200,
        modelAllowanceId: allowanceId,
        modelAllowanceLabel: 'Smart pack',
      });
      expect(fallbackLog).toMatchObject({
        httpStatus: 200,
        modelAllowanceId: null,
        modelAllowanceLabel: null,
      });
    });

    it('refuses with 402 spend_limit_reached when allowance is exhausted and ApiKey.spendLimit is 0', async () => {
      const { id, key } = await newKey({ spendLimit: 0, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: 0,
      });
      await writeModelAllowanceSpendLimitFlag(app, allowanceId, '1');

      const refused = await chat(key).expect(402);
      await untilUsageQueueIsDrained(usageQueue);

      expect(refused.body.error).toMatchObject({
        code: 'spend_limit_reached',
      });
      expect(upstream.requests).toEqual([]);
      expect(await storedSpendLimitFlag(app, id)).toBe('1');
      const [logged] = await usageLogsOf(id);
      expect(logged).toMatchObject({
        httpStatus: 402,
        errorCode: 'spend_limit_reached',
        modelAllowanceId: null,
        modelAllowanceLabel: null,
      });
    });

    it('refuses with 402 spend_limit_reached once the fallback key Spend Limit is reached', async () => {
      const { id, key } = await newKey({ spendLimit: REQUEST_COST, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: REQUEST_COST,
      });

      await spend(key);
      await spend(key);
      expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
      expect(await keySpentOf(id)).toBeCloseTo(REQUEST_COST);

      const refused = await chat(key).expect(402);
      await untilUsageQueueIsDrained(usageQueue);

      expect(refused.body.error).toMatchObject({ code: 'spend_limit_reached' });
      expect(upstream.requests).toHaveLength(2);
      expect(await keySpentOf(id)).toBeCloseTo(REQUEST_COST);
      const refusal = (await usageLogsOf(id)).find((log) => log.httpStatus === 402);
      expect(refusal).toMatchObject({
        errorCode: 'spend_limit_reached',
        modelAllowanceId: null,
        modelAllowanceLabel: null,
      });
    });

    it('allows unlimited fallback when allowance is exhausted and ApiKey.spendLimit is null', async () => {
      const { id, key } = await newKey({ spendLimit: null, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: REQUEST_COST,
      });
      await setModelAllowanceSpent(app, db, allowanceId, REQUEST_COST);

      await spend(key);

      expect(await spentOf(id, allowanceId)).toBeCloseTo(REQUEST_COST);
      expect(await keySpentOf(id)).toBeCloseTo(REQUEST_COST);
      const [logged] = await usageLogsOf(id);
      expect(logged).toMatchObject({
        httpStatus: 200,
        modelAllowanceId: null,
        modelAllowanceLabel: null,
      });
    });

    it('refuses with 429 when the selected allowance Request Rate is exceeded', async () => {
      const { id, key } = await newKey({ spendLimit: 10, spendLimitMode: 'fallback' });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Rate-capped pack',
        modelIds: [smart.modelId],
        spendLimit: 5,
        requestRate: 1,
      });

      await spend(key);
      const limited = await chat(key).expect(429);
      await untilUsageQueueIsDrained(usageQueue);

      expect(limited.body.error).toMatchObject({
        code: 'model_allowance_request_rate_exceeded',
        modelAllowanceId: allowanceId,
      });
    });

    it("applies the key's Request Rate once it spills over", async () => {
      const { id, key } = await newKey({ spendLimitMode: 'fallback', requestRate: 1 });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: REQUEST_COST,
      });
      await setModelAllowanceSpent(app, db, allowanceId, REQUEST_COST);

      await spend(key);
      const limited = await chat(key).expect(429);
      await untilUsageQueueIsDrained(usageQueue);

      expect(limited.body.error).toMatchObject({ code: 'request_rate_exceeded' });
      const refusal = (await usageLogsOf(id)).find((log) => log.httpStatus === 429);
      expect(refusal).toMatchObject({
        errorCode: 'request_rate_exceeded',
        modelAllowanceId: null,
        modelAllowanceLabel: null,
      });
    });

    it("applies the key's Concurrency Limit once it spills over", async () => {
      const { id, key } = await newKey({ spendLimitMode: 'fallback', concurrencyLimit: 1 });
      const allowanceId = await insertModelAllowance(app, db, id, {
        label: 'Smart pack',
        modelIds: [smart.modelId],
        spendLimit: REQUEST_COST,
      });
      await setModelAllowanceSpent(app, db, allowanceId, REQUEST_COST);
      const answer: Record<string, unknown> = JSON.parse(
        openAiChatFixture('upstream-response-tool-call.json'),
      );
      let releaseFirst = (): void => {};
      const heldFirst = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      upstream.reply({
        kind: 'json',
        status: 200,
        body: { ...answer, usage: REPORTED_USAGE },
        onReceived: () => heldFirst,
      });
      upstream.reply({ kind: 'json', status: 200, body: { ...answer, usage: REPORTED_USAGE } });

      const first = chat(key).then((response) => response);
      await untilUpstreamReceived(1);
      const second = chat(key).then((response) => response);
      await sleep(700);
      expect(upstream.requests).toHaveLength(1);
      releaseFirst();

      expect((await first).status).toBe(200);
      expect((await second).status).toBe(200);
      await untilUsageQueueIsDrained(usageQueue);
      expect(upstream.requests).toHaveLength(2);
      const logs = await usageLogsOf(id);
      expect(logs).toHaveLength(2);
      for (const log of logs) {
        expect(log).toMatchObject({ httpStatus: 200, modelAllowanceId: null });
      }
    }, 10_000);
  });
});
