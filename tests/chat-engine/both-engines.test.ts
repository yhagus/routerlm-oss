import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import type { Queue } from 'bullmq';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { apiKeys, upstreamModels } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import type { BothEnginesChatClient, ChatClient } from '@tests/support/chat-client';
import { isRustChatEngine } from '@tests/support/chat-engine-mode';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertOpenAiChatModel } from '@tests/support/inference';
import {
  forgetConcurrencySlots,
  forgetResponseCacheEntries,
  forgetThrottleCounts,
  storedResponseCacheEntries,
} from '@tests/support/redis-state';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { startQueueWorker } = await import('@tests/support/chat-engine');
const { startBothEnginesChatClient } = await import('@tests/support/chat-client');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');

const ADA = { email: 'ada@example.com', password: "ada's password" };
const CHAT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: 'Hello' }] };
const ANSWER: Record<string, unknown> = JSON.parse(
  openAiChatFixture('upstream-response-tool-call.json'),
);
const PRICE_PER_MILLION_TOKENS = 1000;
const REPORTED_USAGE = { prompt_tokens: 120, completion_tokens: 40 };
const REQUEST_COST = 0.16;
const LONGER_THAN_A_WAKE_UP_MS = 700;
const STORE_LIMIT_MS = 5000;
const POLL_INTERVAL_MS = 20;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe.skipIf(!isRustChatEngine)('One API Key served by both chat engines (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: INestApplicationContext;
  let chatClient: BothEnginesChatClient;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let adaCookie: string;
  let apiKey: { key: string; id: string };

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    worker = await startQueueWorker();
    chatClient = await startBothEnginesChatClient(app);
    usageQueue = app.get<Queue>(getQueueToken(USAGE_QUEUE));
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await forgetThrottleCounts(app);
    await forgetConcurrencySlots(app);
    await forgetResponseCacheEntries(app);
    await untilUsageQueueIsDrained(usageQueue);
    await deleteAllUpstreamData(app, worker);
    await truncateTables(app, sql.raw('api_keys, usage_logs'), worker);
    await insertOpenAiChatModel(app, db, { modelName: 'smart', baseUrl: upstream.baseUrl });
    apiKey = await insertApiKey(app, db);
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await worker.close();
    await app.close();
  });

  async function updateApiKey(values: Partial<typeof apiKeys.$inferInsert>): Promise<void> {
    await db.update(apiKeys).set(values).where(eq(apiKeys.id, apiKey.id));
    await app.get(SnapshotService).changed();
  }

  function chat(client: ChatClient) {
    return client
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey.key}`)
      .send(CHAT_REQUEST);
  }

  function upstreamAnswers(onReceived?: () => Promise<void>): void {
    upstream.reply({
      kind: 'json',
      status: 200,
      body: { ...ANSWER, usage: REPORTED_USAGE },
      onReceived,
    });
  }

  async function untilUpstreamReceived(count: number): Promise<void> {
    while (upstream.requests.length < count) {
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async function untilAnswerIsCached(): Promise<void> {
    const deadline = Date.now() + STORE_LIMIT_MS;
    while ((await storedResponseCacheEntries(app, apiKey.id)).length === 0) {
      if (Date.now() > deadline) throw new Error('No engine stored the answer in the cache');
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async function setSpendLimit(spendLimit: number): Promise<void> {
    await request(app.getHttpServer())
      .patch(`/api/api-keys/${apiKey.id}`)
      .set('Cookie', adaCookie)
      .send({ spendLimit })
      .expect(200);
  }

  it('counts one Request Rate window for requests split across both engines', async () => {
    await updateApiKey({ requestRate: 2 });
    upstreamAnswers();
    upstreamAnswers();

    await chat(chatClient.nest).expect(200);
    await chat(chatClient.engine).expect(200);

    const refusedByNest = await chat(chatClient.nest).expect(429);
    const refusedByEngine = await chat(chatClient.engine).expect(429);
    expect(refusedByNest.body.error).toMatchObject({ code: 'request_rate_exceeded' });
    expect(refusedByEngine.body.error).toMatchObject({ code: 'request_rate_exceeded' });
    expect(upstream.requests).toHaveLength(2);
  });

  it('makes a request on one engine wait for the Concurrency Limit slot a request on the other holds', async () => {
    await updateApiKey({ concurrencyLimit: 1 });
    let answerFirst = (): void => {};
    const firstAnswered = new Promise<void>((resolve) => (answerFirst = resolve));
    upstreamAnswers(() => firstAnswered);
    upstreamAnswers();

    const onNest = chat(chatClient.nest).then((response) => response.status);
    await untilUpstreamReceived(1);
    const onEngine = chat(chatClient.engine).then((response) => response.status);
    await sleep(LONGER_THAN_A_WAKE_UP_MS);
    expect(upstream.requests).toHaveLength(1);
    answerFirst();

    expect(await onNest).toBe(200);
    expect(await onEngine).toBe(200);
    expect(upstream.requests).toHaveLength(2);
  });

  it('recomputes a missing Spend Limit flag before the engine serves the key', async () => {
    await db.update(upstreamModels).set({
      inputPrice: PRICE_PER_MILLION_TOKENS,
      outputPrice: PRICE_PER_MILLION_TOKENS,
    });
    await setSpendLimit(REQUEST_COST / 2);
    upstreamAnswers();
    await chat(chatClient.nest).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
    await chat(chatClient.engine).expect(402);

    await setSpendLimit(1);
    upstreamAnswers();
    await chat(chatClient.engine).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
    await setSpendLimit(2 * REQUEST_COST - 0.01);

    const refused = await chat(chatClient.engine).expect(402);
    expect(refused.body.error).toMatchObject({ code: 'spend_limit_reached' });
    expect(upstream.requests).toHaveLength(2);
  });

  it('serves on one engine the cached answer the other engine stored', async () => {
    await updateApiKey({ responseCache: true });
    upstreamAnswers();

    const miss = await chat(chatClient.nest).expect(200);
    await untilAnswerIsCached();
    const hit = await chat(chatClient.engine).expect(200);

    expect(hit.headers['x-routerlm-response-cache']).toBe('hit');
    expect(hit.text).toBe(miss.text);
    expect(upstream.requests).toHaveLength(1);
  });
});
