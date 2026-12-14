import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Queue, QueueEvents } from 'bullmq';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers, upstreamModels, usageLogs } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertOpenAiChatModel, UPSTREAM_MODEL_ID } from '@tests/support/inference';
import { usagesAtRatioReply } from '@tests/support/kimi-code-usages';
import { GENERAL_REMAINS, remainsReply } from '@tests/support/minimax-m-plan-remains';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE, QUOTA_METERS_QUEUE } = await import('@/queue/models/queue-names');

describe('Quota Warm-up', () => {
  let app: NestNodeApplication;
  let worker: TestingModule;
  let db: Database;
  let queue: Queue;
  let readings: Queue;
  let events: QueueEvents;
  let upstream: FakeUpstream;
  let cookie: string;
  let id: string;
  let model: string;
  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    queue = app.get<Queue>(getQueueToken(USAGE_QUEUE));
    await queue.obliterate({ force: true });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    readings = worker.get<Queue>(getQueueToken(QUOTA_METERS_QUEUE));
    events = new QueueEvents(QUOTA_METERS_QUEUE, { connection: { url: redisUrl.toString() } });
    await events.waitUntilReady();
    upstream = await FakeUpstream.start();
  });
  beforeEach(async () => {
    await untilUsageQueueIsDrained(queue);
    upstream.reset();
    await deleteAllUpstreamData(app, worker);
    cookie = await setUpFirstUser(app, { email: 'warm@example.com', password: 'warm up testing' });
    const inserted = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    id = inserted.providerAccountId;
    await db
      .update(providers)
      .set({ quotaReader: 'minimax-m-plan', quirks: { quotaBaseUrl: upstream.baseUrl } })
      .where(eq(providers.id, inserted.providerId));
    const [row] = await db
      .update(upstreamModels)
      .set({ inputPrice: 1, outputPrice: 1, cacheReadPrice: 1, cacheWritePrice: 1 })
      .returning({ id: upstreamModels.id });
    model = row.id;
    await app.get(SnapshotService).changed();
  });
  afterAll(async () => {
    await untilUsageQueueIsDrained(queue);
    await events.close();
    await readings.obliterate({ force: true });
    await worker.close();
    await queue.obliterate({ force: true });
    await app.close();
    await upstream.close();
  });
  async function tick() {
    await worker.get(SnapshotService).changed();
    const task = await readings.add('read-due-accounts', {});
    await task.waitUntilFinished(events);
  }
  function patch(warmUp: unknown) {
    return request(app.getHttpServer())
      .patch('/api/provider-accounts/' + id)
      .set('Cookie', cookie)
      .send({ warmUp });
  }
  function configure() {
    return patch({
      mode: 'scheduled',
      upstreamModelId: model,
      timeZone: 'Asia/Jakarta',
      times: ['06:00', '11:00'],
    }).expect(200);
  }
  function run() {
    return request(app.getHttpServer())
      .post('/api/provider-accounts/' + id + '/warm-up')
      .set('Cookie', cookie)
      .expect(200);
  }
  function quota(percent = 100) {
    const now = Date.now();
    upstream.reply(
      remainsReply([
        {
          ...GENERAL_REMAINS,
          start_time: now,
          end_time: now + 18_000_000,
          current_interval_remaining_percent: percent,
        },
      ]),
    );
  }
  function success() {
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
    });
  }
  it.each(['kimi-code', 'openai-codex'] as const)(
    'reads the main five-hour window for %s',
    async (reader) => {
      await db.update(providers).set({ quotaReader: reader });
      await app.get(SnapshotService).changed();
      await configure();
      const reset = new Date(Date.now() + 18_000_000);
      if (reader === 'kimi-code') upstream.reply(usagesAtRatioReply(0, reset));
      else
        upstream.reply({
          kind: 'json',
          status: 200,
          body: {
            rate_limit: {
              primary_window: {
                used_percent: 0,
                limit_window_seconds: 18000,
                reset_at: Math.floor(reset.getTime() / 1000),
              },
            },
          },
        });
      success();
      expect((await run()).body).toMatchObject({ status: 'success', attempts: 1 });
      expect(upstream.lastRequest.body).toMatchObject({
        messages: [{ role: 'user', content: 'ping' }],
      });
    },
  );
  it('skips an unlimited account during a live request without waiting or using a retry', async () => {
    await configure();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
      onReceived: () => gate,
    });
    const probe = request(app.getHttpServer())
      .post('/api/playground/upstream-models/' + model + '/probe')
      .set('Cookie', cookie)
      .expect(200)
      .then((response) => response.body);
    try {
      await vi.waitFor(() => expect(upstream.requests).toHaveLength(1));
      quota();
      const response = await run();
      expect(response.body).toMatchObject({
        status: 'skipped',
        reason: 'Account busy or idle status unknown',
      });
      expect(response.body.attempts ?? 0).toBe(0);
    } finally {
      release();
      await probe;
    }
  });
  it('keeps a rejected account enabled and does not retry a 401', async () => {
    await configure();
    quota();
    upstream.reply({ kind: 'json', status: 401, body: { error: 'denied' } });
    const failed = await run();
    expect(failed.body).toMatchObject({ status: 'failed', closed: true, attempts: 1 });
    expect(failed.body.retryAt).toBeUndefined();
    const [account] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    expect(account.isEnabled).toBe(true);
    expect(account.disabledReason).toBeNull();
  });
  it('stops when the model has no price for reported tokens', async () => {
    await db.update(upstreamModels).set({ inputPrice: null, outputPrice: null });
    await app.get(SnapshotService).changed();
    await configure();
    quota();
    success();
    const response = await run();
    expect(response.body).toMatchObject({
      status: 'failed',
      closed: true,
      reason: 'Cost unknown or usage incomplete',
    });
    expect(response.body.retryAt).toBeUndefined();
  });
  it('applies a bulk daily schedule and runs at the configured local minute only once', async () => {
    const format = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const times = [format.format(Date.now()), format.format(Date.now() + 60000)];
    await request(app.getHttpServer())
      .post('/api/provider-accounts/configure-warm-up')
      .set('Cookie', cookie)
      .send({
        accountIds: [id],
        warmUp: { mode: 'scheduled', upstreamModelId: model, timeZone: 'Asia/Jakarta', times },
      })
      .expect(204);
    quota();
    success();
    await tick();
    await tick();
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    expect(row.warmUpState).toMatchObject({
      attempts: 1,
      status: 'success',
      lastScheduledMinute: expect.any(Number),
    });
  });
  it('keeps paid use on another model from triggering a warm-up but ignores weekly-only use', async () => {
    await configure();
    const [account] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    await db.insert(usageLogs).values({
      providerAccountId: id,
      userId: account.userId,
      createdAt: new Date(),
      upstreamModelName: 'other-chat',
      cost: 0.01,
      clientProtocol: 'openai-chat',
      isStreamed: false,
      httpStatus: 200,
      requestBytes: 10,
      responseBytes: 10,
      durationMs: 10,
      attemptCount: 1,
    });
    quota();
    expect((await run()).body.reason).toBe('Account already used');
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    await db.update(usageLogs).set({ upstreamModelName: 'MiniMax-M4' });
    await db.update(providerAccounts).set({ warmUpState: {} }).where(eq(providerAccounts.id, id));
    quota();
    success();
    expect((await run()).body.status).toBe('success');
  });
  it('tracks the next reset when a client has already used the recovered window', async () => {
    const now = Date.now();
    await db
      .update(providerAccounts)
      .set({
        warmUp: { mode: 'recovery', upstreamModelId: model },
        warmUpState: {
          since: now - 18000000,
          resetAt: now - 1000,
          closed: true,
          attempts: 1,
          checkedAt: now,
        },
        quotaCheckedAt: new Date(now),
      })
      .where(eq(providerAccounts.id, id));
    quota(80);
    await tick();
    const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    expect(row.warmUpState.resetAt).toBeGreaterThan(now);
    expect(row.warmUpState.status).toBe('skipped');
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    await tick();
    expect(upstream.requests).toHaveLength(1);
  });
  it('starts a new cycle on a passed reset even if both readings show 100%', async () => {
    await db
      .update(providerAccounts)
      .set({
        warmUp: { mode: 'recovery', upstreamModelId: model },
        warmUpState: {
          attempts: 1,
          closed: true,
          since: Date.now() - 18000000,
          resetAt: Date.now() - 1000,
          checkedAt: Date.now(),
        },
        quotaCheckedAt: new Date(),
      })
      .where(eq(providerAccounts.id, id));
    quota();
    success();
    await tick();
    const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    expect(row.warmUpState).toMatchObject({ status: 'success', attempts: 1 });
  });
  it('retries a zero-cost response on a worker tick but stops at three sends', async () => {
    await configure();
    for (let count = 1; count <= 3; count++) {
      quota();
      upstream.reply({
        kind: 'json',
        status: 200,
        body: {
          id: 'chatcmpl-free',
          object: 'chat.completion',
          model: UPSTREAM_MODEL_ID,
          choices: [
            { index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' },
          ],
          usage: { prompt_tokens: 0, completion_tokens: 0 },
        },
      });
      if (count === 1) await run();
      else await tick();
      const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
      expect(row.warmUpState.attempts).toBe(count);
      if (count < 3) {
        expect(row.warmUpState.retryAt).toBeGreaterThan(Date.now());
        await db
          .update(providerAccounts)
          .set({ warmUpState: { ...row.warmUpState, retryAt: Date.now() - 1000 } })
          .where(eq(providerAccounts.id, id));
      } else expect(row.warmUpState.reason).toContain('Retry limit reached');
    }
    quota();
    await run();
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(3);
  });
  it('sends ping once per cycle and records its own filterable usage without a key', async () => {
    await configure();
    quota();
    success();
    expect((await run()).body).toMatchObject({ status: 'success', attempts: 1 });
    expect(upstream.lastRequest.body).toMatchObject({
      model: UPSTREAM_MODEL_ID,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 16,
    });
    await untilUsageQueueIsDrained(queue);
    const logs = await request(app.getHttpServer())
      .get('/api/usage?isQuotaWarmUp=true')
      .set('Cookie', cookie)
      .expect(200);
    expect(logs.body.items).toEqual([
      expect.objectContaining({ isQuotaWarmUp: true, isPlayground: false, apiKeyId: null }),
    ]);
    await patch(null).expect(200);
    await configure();
    quota();
    await run();
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });
  it('never sends on partial quota or an expired reset', async () => {
    await configure();
    quota(98);
    expect((await run()).body).toMatchObject({ status: 'skipped' });
    upstream.reply(
      remainsReply([
        {
          ...GENERAL_REMAINS,
          end_time: Date.now() - 1000,
          current_interval_remaining_percent: 100,
        },
      ]),
    );
    expect((await run()).body.reason).toContain('reset');
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
  });
  it('rejects invalid configuration, weekly-only models and cross-workspace bulk selections', async () => {
    await patch({
      mode: 'scheduled',
      upstreamModelId: model,
      timeZone: 'Invalid',
      times: ['25:00'],
    }).expect(400);
    await request(app.getHttpServer())
      .post('/api/provider-accounts/configure-warm-up')
      .set('Cookie', cookie)
      .send({ accountIds: [id, crypto.randomUUID()], warmUp: null })
      .expect(404);
    await db.update(upstreamModels).set({ upstreamModelId: 'MiniMax-M4' });
    await app.get(SnapshotService).changed();
    await patch({ mode: 'recovery', upstreamModelId: model }).expect(400);
  });
  it('persists a retry delay for upstream errors and does not disable the account', async () => {
    await configure();
    quota();
    upstream.reply({ kind: 'json', status: 503, body: { error: 'busy' } });
    expect((await run()).body).toMatchObject({
      status: 'failed',
      attempts: 1,
      retryAt: expect.any(Number),
    });
    quota();
    await run();
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
    expect(row.isEnabled).toBe(true);
  });
  it('evaluates immediately when recovery is enabled and deduplicates concurrent triggers', async () => {
    quota();
    success();
    await patch({ mode: 'recovery', upstreamModelId: model }).expect(200);
    await vi.waitFor(async () => {
      const [row] = await db.select().from(providerAccounts).where(eq(providerAccounts.id, id));
      expect(row.warmUpState.status).toBe('success');
    });
    quota();
    quota();
    await Promise.all([run(), run()]);
    expect(upstream.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });
});
