import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { apiKeys, models, usageLogs } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertApiKeyOwnedBy, insertOpenAiChatModel } from '@tests/support/inference';
import {
  forgetResponseCacheEntries,
  responseCacheEntryTtlSeconds,
  storedResponseCacheEntries,
} from '@tests/support/redis-state';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import { insertTenant } from '@tests/support/workspace-owner';
import type { ChatClient } from '@tests/support/chat-client';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');
const { startChatClient } = await import('@tests/support/chat-client');

const PROMPT_TEXT = 'Which umbrella should I pack for Lisbon?';
const FIRST_ANSWER = 'Pack the small blue one.';
const SECOND_ANSWER = 'Pack the large green one.';
const CHAT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: PROMPT_TEXT }] };
const CACHE_HEADER = 'x-routerlm-response-cache';
const WAIT_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;
const DEFAULT_TTL_SECONDS = 86_400;
const OPS = { email: 'ops@example.com', password: "ops's password" };

describe('Response Cache (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let apiKey: string;
  let apiKeyId: string;
  let modelId: string;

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
    await forgetResponseCacheEntries(app);
    ({ modelId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    }));
    ({ key: apiKey, id: apiKeyId } = await insertApiKey(app, db));
    await turnResponseCacheOn(apiKeyId);
  });

  afterAll(async () => {
    await upstream.close();
    await worker.close();
    await usageQueue.obliterate({ force: true });
    await chatClient.stop();
    await app.close();
  });

  async function turnResponseCacheOn(id: string): Promise<void> {
    await db.update(apiKeys).set({ responseCache: true }).where(eq(apiKeys.id, id));
    await app.get(SnapshotService).changed();
  }

  function chat(body: object = CHAT_REQUEST, key = apiKey) {
    return chatClient.post('/v1/chat/completions').set('Authorization', `Bearer ${key}`).send(body);
  }

  function upstreamAnswers(content: string): void {
    const answer: { choices: { message: object }[] } = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({
      kind: 'json',
      status: 200,
      body: {
        ...answer,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      },
    });
  }

  async function until<T>(read: () => Promise<T>, isDone: (value: T) => boolean): Promise<T> {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    let value = await read();
    while (!isDone(value) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      value = await read();
    }
    return value;
  }

  function storedEntries(id = apiKeyId): Promise<Buffer[]> {
    return until(
      () => storedResponseCacheEntries(app, id),
      (entries) => entries.length > 0,
    );
  }

  function writtenUsageLogs(count: number) {
    return until(
      () => db.select().from(usageLogs),
      (rows) => rows.length >= count,
    );
  }

  it('answers the same request again from the cache without reaching the Provider', async () => {
    upstreamAnswers(FIRST_ANSWER);

    const miss = await chat().expect(200);
    await storedEntries();
    const hit = await chat().expect(200);

    expect(miss.headers[CACHE_HEADER]).toBe('miss');
    expect(hit.headers[CACHE_HEADER]).toBe('hit');
    expect(hit.headers['content-type']).toBe(miss.headers['content-type']);
    expect(hit.text).toBe(miss.text);
    expect(upstream.requests).toHaveLength(1);
    expect(await responseCacheEntryTtlSeconds(app, apiKeyId)).toEqual([
      expect.toSatisfy((ttl: number) => ttl > DEFAULT_TTL_SECONDS - 60),
    ]);
  });

  it('records a hit as a Usage Log marked as served from the cache, with Cost 0', async () => {
    upstreamAnswers(FIRST_ANSWER);
    await chat().expect(200);
    await storedEntries();
    await chat().expect(200);

    const rows = await writtenUsageLogs(2);
    const original = rows.find((row) => !row.isServedFromResponseCache);
    const served = rows.find((row) => row.isServedFromResponseCache);
    expect(original?.inputTokens).toBe(20);
    expect(served).toMatchObject({
      apiKeyId,
      modelId,
      httpStatus: 200,
      finishReason: 'stop',
      inputTokens: original?.inputTokens,
      outputTokens: original?.outputTokens,
      cacheReadTokens: original?.cacheReadTokens,
      cost: 0,
      attemptCount: 0,
      providerAccountId: null,
    });

    const cookie = await setUpFirstUser(app, OPS);
    const listed = await request(app.getHttpServer())
      .get('/api/usage?isServedFromResponseCache=true')
      .set('Cookie', cookie)
      .expect(200);
    expect(listed.body.items).toEqual([
      expect.objectContaining({ id: served?.id, isServedFromResponseCache: true }),
    ]);
  });

  it('never keeps answers for an API Key without the Response Cache on', async () => {
    const { key } = await insertApiKey(app, db);
    upstreamAnswers(FIRST_ANSWER);
    upstreamAnswers(FIRST_ANSWER);

    const first = await chat(CHAT_REQUEST, key).expect(200);
    await chat(CHAT_REQUEST, key).expect(200);

    expect(first.headers[CACHE_HEADER]).toBeUndefined();
    expect(upstream.requests).toHaveLength(2);
  });

  it('never keeps a streamed answer', async () => {
    upstream.reply({ kind: 'stream', events: openAiChatFixture('upstream-stream-tool-call.sse') });

    const streamed = await chat({ ...CHAT_REQUEST, stream: true }).expect(200);
    await writtenUsageLogs(1);

    expect(streamed.headers[CACHE_HEADER]).toBeUndefined();
    expect(await storedResponseCacheEntries(app, apiKeyId)).toEqual([]);
  });

  it('skips the lookup for Cache-Control: no-cache and keeps the fresh answer', async () => {
    upstreamAnswers(FIRST_ANSWER);
    upstreamAnswers(SECOND_ANSWER);
    await chat().expect(200);
    const [firstEntry] = await storedEntries();

    const bypass = await chat().set('Cache-Control', 'no-cache').expect(200);
    await until(
      async () => (await storedResponseCacheEntries(app, apiKeyId))[0],
      (entry) => entry !== undefined && !entry.equals(firstEntry),
    );
    const hit = await chat().expect(200);

    expect(bypass.headers[CACHE_HEADER]).toBe('bypass');
    expect(bypass.text).toContain(SECOND_ANSWER);
    expect(hit.headers[CACHE_HEADER]).toBe('hit');
    expect(hit.text).toBe(bypass.text);
    expect(upstream.requests).toHaveLength(2);
  });

  it('never answers one API Key from the entries of another', async () => {
    const other = await insertApiKey(app, db);
    await turnResponseCacheOn(other.id);
    upstreamAnswers(FIRST_ANSWER);
    upstreamAnswers(SECOND_ANSWER);
    await chat().expect(200);
    await storedEntries();

    const otherAnswer = await chat(CHAT_REQUEST, other.key).expect(200);

    expect(otherAnswer.headers[CACHE_HEADER]).toBe('miss');
    expect(otherAnswer.text).toContain(SECOND_ANSWER);
    expect(upstream.requests).toHaveLength(2);
  });

  it("never answers a tenant's key from the entries of another workspace's Model of the same name", async () => {
    const graceId = await insertTenant(app, 'grace@example.com');
    await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
      customOwnerId: graceId,
    });
    const grace = await insertApiKeyOwnedBy(app, db, graceId);
    await turnResponseCacheOn(grace.id);
    upstreamAnswers(FIRST_ANSWER);
    upstreamAnswers(SECOND_ANSWER);
    await chat().expect(200);
    await storedEntries();

    const graceAnswer = await chat(CHAT_REQUEST, grace.key).expect(200);

    expect(graceAnswer.headers[CACHE_HEADER]).toBe('miss');
    expect(graceAnswer.text).toContain(SECOND_ANSWER);
  });

  it.each([
    ['Parameter Policy', { parameterPolicy: { systemPrompt: 'Answer in one sentence.' } }],
    ['Persona', { personaEnabled: false }],
  ] as const)('starts fresh entries once the %s of the Model changes', async (_name, changes) => {
    upstreamAnswers(FIRST_ANSWER);
    upstreamAnswers(SECOND_ANSWER);
    await chat().expect(200);
    await storedEntries();
    await db.update(models).set(changes).where(eq(models.id, modelId));
    await app.get(SnapshotService).changed();

    const afterChange = await chat().expect(200);

    expect(afterChange.headers[CACHE_HEADER]).toBe('miss');
    expect(upstream.requests).toHaveLength(2);
  });

  it('never keeps an upstream error', async () => {
    upstream.reply({ kind: 'json', status: 500, body: { error: { message: 'down' } } });

    await chat().expect((response) => expect(response.status).toBeGreaterThanOrEqual(500));
    await writtenUsageLogs(1);

    expect(await storedResponseCacheEntries(app, apiKeyId)).toEqual([]);
  });

  it('keeps neither the prompt nor the answer readable in Redis', async () => {
    upstreamAnswers(FIRST_ANSWER);
    await chat().expect(200);

    const [entry] = await storedEntries();

    expect(entry.toString('latin1')).not.toContain(PROMPT_TEXT);
    expect(entry.toString('latin1')).not.toContain(FIRST_ANSWER);
  });

  describe('clearing', () => {
    let cookie: string;

    beforeEach(async () => {
      cookie = await setUpFirstUser(app, OPS);
      upstreamAnswers(FIRST_ANSWER);
      await chat().expect(200);
      await storedEntries();
    });

    function dashboard(method: 'post' | 'patch', path: string) {
      return request(app.getHttpServer())
        [method](`/api/api-keys/${apiKeyId}${path}`)
        .set('Cookie', cookie);
    }

    it('empties the entries of an API Key on request', async () => {
      await dashboard('post', '/response-cache/clear').expect(204);

      expect(await storedResponseCacheEntries(app, apiKeyId)).toEqual([]);
    });

    it('empties the entries when the Response Cache is turned off for the API Key', async () => {
      const updated = await dashboard('patch', '').send({ responseCache: false }).expect(200);

      expect(updated.body.responseCache).toBe(false);
      expect(await storedResponseCacheEntries(app, apiKeyId)).toEqual([]);
    });

    it('empties the entries when the API Key is revoked', async () => {
      await dashboard('post', '/revoke').expect(204);

      expect(await storedResponseCacheEntries(app, apiKeyId)).toEqual([]);
    });
  });
});
