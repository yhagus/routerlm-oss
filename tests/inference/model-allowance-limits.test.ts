import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { createApiKey } from '@tests/support/api-keys';
import { type FakeReply, FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertOpenAiChatModel, UPSTREAM_MODEL_ID } from '@tests/support/inference';
import { insertModelGroup } from '@tests/support/model-groups';
import { insertModelAllowance } from '@tests/support/model-allowances';
import { portOf } from '@tests/support/port-of';
import { forgetConcurrencySlots, forgetThrottleCounts } from '@tests/support/redis-state';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import type { ChatClient } from '@tests/support/chat-client';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { startChatClient } = await import('@tests/support/chat-client');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');

const ADA = { email: 'ada@example.com', password: "ada's password" };
const LONGER_THAN_A_WAKE_UP_MS = 700;
const SUCCESS_BODY: unknown = JSON.parse(openAiChatFixture('upstream-response-tool-call.json'));
const SUCCESS: FakeReply = { kind: 'json', status: 200, body: SUCCESS_BODY };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface HeldReply {
  reply: FakeReply;
  answer: () => void;
}

function heldReply(): HeldReply {
  let answer = (): void => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  return {
    reply: { kind: 'json', status: 200, body: SUCCESS_BODY, onReceived: () => answered },
    answer,
  };
}

describe('Model Allowance Request Rate and Concurrency (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let adaCookie: string;
  let smart: { modelId: string };
  let fast: { modelId: string };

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
    await forgetThrottleCounts(app);
    await forgetConcurrencySlots(app);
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
      allowedModelIds: [smart.modelId, fast.modelId],
      ...options,
    });
  }

  function chat(
    key: string,
    model = 'smart',
    options: { stream?: boolean; signal?: AbortSignal; gateway?: string } = {},
  ): Promise<Response> {
    return fetch(`${options.gateway ?? chatClient.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: options.stream ?? false,
        messages: [{ role: 'user', content: 'Hello' }],
      }),
      signal: options.signal,
    });
  }

  async function served(
    key: string,
    model = 'smart',
    options: { stream?: boolean; signal?: AbortSignal; gateway?: string } = {},
  ): Promise<Response> {
    const response = await chat(key, model, options);
    expect(response.status).toBe(200);
    return response;
  }

  async function limited(
    key: string,
    model = 'smart',
    options: { stream?: boolean; signal?: AbortSignal; gateway?: string } = {},
  ): Promise<Response> {
    const response = await chat(key, model, options);
    expect(response.status).toBe(429);
    return response;
  }

  function setRequestRate(keyId: string, allowanceId: string, requestRate: number | null) {
    return request(app.getHttpServer())
      .patch(`/api/api-keys/${keyId}/allowances/${allowanceId}`)
      .set('Cookie', adaCookie)
      .send({ requestRate })
      .expect(200);
  }

  async function setWaitBudget(seconds: number): Promise<void> {
    await request(app.getHttpServer())
      .put('/api/settings/concurrency-wait')
      .set('Cookie', adaCookie)
      .send({ seconds })
      .expect(200);
  }

  async function untilUpstreamReceived(count: number): Promise<void> {
    while (upstream.requests.length < count) {
      await sleep(10);
    }
  }

  it('refuses past a Model Allowance Request Rate with 429 naming it, without counting the key rate', async () => {
    const { id, key } = await newKey({ requestRate: 2 });
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      requestRate: 1,
    });

    upstream.reply(SUCCESS);
    await served(key);
    const refused = await limited(key);
    expect(await refused.json()).toMatchObject({
      error: { code: 'model_allowance_request_rate_exceeded', modelAllowanceId: allowanceId },
    });

    upstream.reply(SUCCESS);
    await served(key, 'fast');
    const keyRefused = await limited(key, 'fast');
    expect(await keyRefused.json()).toMatchObject({ error: { code: 'request_rate_exceeded' } });
  });

  it('keeps the rate isolated across Model Allowances and keys', async () => {
    const first = await newKey();
    await insertModelAllowance(app, db, first.id, {
      modelIds: [smart.modelId],
      requestRate: 1,
    });
    await insertModelAllowance(app, db, first.id, {
      modelIds: [fast.modelId],
      requestRate: 1,
    });
    const second = await newKey();
    await insertModelAllowance(app, db, second.id, {
      modelIds: [smart.modelId],
      requestRate: 1,
    });

    upstream.reply(SUCCESS);
    await served(first.key, 'smart');
    expect((await chat(first.key, 'smart')).status).toBe(429);
    upstream.reply(SUCCESS);
    await served(first.key, 'fast');
    upstream.reply(SUCCESS);
    await served(second.key, 'smart');
  });

  it('starts a fresh count when the Model Allowance Request Rate changes', async () => {
    const { id, key } = await newKey();
    const allowanceId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      requestRate: 1,
    });

    upstream.reply(SUCCESS);
    await served(key);
    await limited(key);

    await setRequestRate(id, allowanceId, 5);

    upstream.reply(SUCCESS);
    await served(key);
  });

  it('keeps serving past the Model Allowance Request Rate while Redis is unavailable', async () => {
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId], requestRate: 1 });
    const { app: gateway } = await createTestApp();
    try {
      const gatewayUrl = `http://127.0.0.1:${portOf((await gateway.listen(0, '127.0.0.1')).address())}`;
      gateway.get(RedisConnection).client.disconnect();

      upstream.reply(SUCCESS);
      await served(key, 'smart', { gateway: gatewayUrl });
      upstream.reply(SUCCESS);
      await served(key, 'smart', { gateway: gatewayUrl });
    } finally {
      await gateway.close();
    }
  });

  it('limits a Model Allowance on a Response Cache hit exactly as on a miss', async () => {
    const { id, key } = await newKey({ responseCache: true });
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId], requestRate: 1 });

    upstream.reply(SUCCESS);
    await served(key);
    const refused = await limited(key);

    expect(await refused.json()).toMatchObject({
      error: { code: 'model_allowance_request_rate_exceeded' },
    });
    expect(upstream.requests).toHaveLength(1);
  });

  it('limits the bare Model Name and the group-prefixed name the same', async () => {
    const groupId = await insertModelGroup(app, db, 'fast', [smart.modelId]);
    const { id, key } = await newKey({ allowedModelGroupIds: [groupId] });
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId], requestRate: 1 });

    upstream.reply(SUCCESS);
    await served(key, 'fast/smart');
    const refused = await limited(key, 'smart');

    expect(await refused.json()).toMatchObject({
      error: { code: 'model_allowance_request_rate_exceeded' },
    });
  });

  it('leaves Direct Upstream Access and Models in no Model Allowance under the key limits alone', async () => {
    const directName = `upstream/acme-smart/${UPSTREAM_MODEL_ID}`;
    const { id, key } = await newKey({ directUpstreamAccess: true, requestRate: 3 });
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId], requestRate: 1 });

    upstream.reply(SUCCESS);
    await served(key, 'smart');
    await limited(key, 'smart');
    upstream.reply(SUCCESS);
    await served(key, 'fast');
    upstream.reply(SUCCESS);
    await served(key, directName);

    expect(upstream.requests).toHaveLength(3);
  });

  it('makes a request past a Model Allowance Concurrency Limit wait for a slot', async () => {
    const { id, key } = await newKey({ concurrencyLimit: 1 });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });
    const first = heldReply();
    upstream.reply(first.reply);
    upstream.reply(SUCCESS);

    const firstResponse = chat(key);
    await untilUpstreamReceived(1);
    const secondResponse = chat(key);
    await sleep(LONGER_THAN_A_WAKE_UP_MS);
    expect(upstream.requests).toHaveLength(1);
    first.answer();

    expect((await firstResponse).status).toBe(200);
    expect((await secondResponse).status).toBe(200);
  });

  it('refuses past the selected Model Allowance Request Rate without spilling over to a broader one', async () => {
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId, fast.modelId] });
    const packId = await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      requestRate: 1,
    });

    upstream.reply(SUCCESS);
    await served(key);
    const refused = await limited(key);

    expect(await refused.json()).toMatchObject({
      error: { code: 'model_allowance_request_rate_exceeded', modelAllowanceId: packId },
    });
  });

  it('makes a request wait on the selected Model Allowance Concurrency Limit without spilling over', async () => {
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId, fast.modelId] });
    await insertModelAllowance(app, db, id, { modelIds: [smart.modelId], concurrencyLimit: 1 });
    const first = heldReply();
    upstream.reply(first.reply);
    upstream.reply(SUCCESS);

    const firstResponse = chat(key);
    await untilUpstreamReceived(1);
    const secondResponse = chat(key);
    await sleep(LONGER_THAN_A_WAKE_UP_MS);
    expect(upstream.requests).toHaveLength(1);
    first.answer();

    expect((await firstResponse).status).toBe(200);
    expect((await secondResponse).status).toBe(200);
  });

  it('refuses a request still waiting on a Model Allowance when the shared budget runs out', async () => {
    await setWaitBudget(1);
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });
    const first = heldReply();
    upstream.reply(first.reply);

    const firstResponse = chat(key);
    await untilUpstreamReceived(1);
    const refused = await chat(key);
    first.answer();
    await firstResponse;

    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(await refused.json()).toMatchObject({
      error: { code: 'concurrency_wait_exceeded' },
    });
    expect(upstream.requests).toHaveLength(1);
  });

  it("never lets a request waiting on one Model Allowance hold the key's slot", async () => {
    const { id, key } = await newKey({ concurrencyLimit: 2 });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });
    await insertModelAllowance(app, db, id, {
      modelIds: [fast.modelId],
      concurrencyLimit: 1,
    });
    const first = heldReply();
    upstream.reply(first.reply);
    upstream.reply(SUCCESS);
    upstream.reply(SUCCESS);

    const firstResponse = chat(key, 'smart');
    await untilUpstreamReceived(1);
    const waiting = chat(key, 'smart');
    await sleep(LONGER_THAN_A_WAKE_UP_MS);
    const other = await chat(key, 'fast');
    expect(other.status).toBe(200);
    first.answer();

    expect((await firstResponse).status).toBe(200);
    expect((await waiting).status).toBe(200);
  });

  it('keeps a Model in no Model Allowance serving while another Model Allowance is full', async () => {
    const { id, key } = await newKey({ concurrencyLimit: 2 });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });
    const first = heldReply();
    upstream.reply(first.reply);
    upstream.reply(SUCCESS);

    const firstResponse = chat(key, 'smart');
    await untilUpstreamReceived(1);
    const other = await chat(key, 'fast');
    first.answer();

    expect(other.status).toBe(200);
    expect((await firstResponse).status).toBe(200);
  });

  it('releases both slots after success, stream end, failure and client disconnect', async () => {
    const { id, key } = await newKey({ concurrencyLimit: 1 });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });

    upstream.reply(SUCCESS);
    await served(key);
    upstream.reply(SUCCESS);
    await served(key);

    upstream.reply({ kind: 'stream', events: openAiChatFixture('upstream-stream-tool-call.sse') });
    const streamed = await chat(key, 'smart', { stream: true });
    await streamed.text();
    expect(streamed.status).toBe(200);
    upstream.reply(SUCCESS);
    await served(key);

    upstream.reply({
      kind: 'json',
      status: 400,
      body: { error: { message: 'bad', type: 'invalid_request_error' } },
    });
    const failed = await chat(key);
    expect(failed.status).toBe(400);
    upstream.reply(SUCCESS);
    await served(key);

    const held = heldReply();
    const before = upstream.requests.length;
    upstream.reply(held.reply);
    const heldResponse = chat(key);
    await untilUpstreamReceived(before + 1);
    const leavingClient = new AbortController();
    const leaving = chat(key, 'smart', { signal: leavingClient.signal }).catch(() => null);
    await sleep(100);
    leavingClient.abort();
    await leaving;
    held.answer();
    await heldResponse;
    upstream.reply(SUCCESS);
    await served(key);
  });

  it('does not wait on a Model Allowance Concurrency Limit while Redis is unavailable', async () => {
    const { id, key } = await newKey({ concurrencyLimit: 1 });
    await insertModelAllowance(app, db, id, {
      modelIds: [smart.modelId],
      concurrencyLimit: 1,
    });
    const { app: gateway } = await createTestApp();
    try {
      const gatewayUrl = `http://127.0.0.1:${portOf((await gateway.listen(0, '127.0.0.1')).address())}`;
      gateway.get(RedisConnection).client.disconnect();
      const first = heldReply();
      upstream.reply(first.reply);
      upstream.reply(SUCCESS);

      const firstResponse = chat(key, 'smart', { gateway: gatewayUrl });
      await untilUpstreamReceived(1);
      const second = await chat(key, 'smart', { gateway: gatewayUrl });
      first.answer();

      expect(second.status).toBe(200);
      expect((await firstResponse).status).toBe(200);
    } finally {
      await gateway.close();
    }
  });
});
