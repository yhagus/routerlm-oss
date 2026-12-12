import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import type { Database } from '@/db/schemas/relations';
import { models, usageLogs } from '@/db/schemas';
import { addOpenAiChatRoute, insertApiKey, UPSTREAM_MODEL_ID } from '@tests/support/inference';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import type { ChatClient } from '@tests/support/chat-client';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');
const { startChatClient } = await import('@tests/support/chat-client');

const WORKER_WRITE_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;
const CHAT_REQUEST = { model: 'smart', stream: true, messages: [{ role: 'user', content: 'Hi' }] };

describe('WorkBuddy credit metadata in Usage Logs (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let apiKey: string;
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
    [{ id: modelId }] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'smart' })
      .returning({ id: models.id });
    await addOpenAiChatRoute(app, db, modelId, {
      baseUrl: upstream.baseUrl,
      providerSlug: 'workbuddy',
      priority: 0,
    });
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterAll(async () => {
    await upstream.close();
    await worker.close();
    await usageQueue.obliterate({ force: true });
    await chatClient.stop();
    await app.close();
  });

  function chat(body: object) {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send(body);
  }

  function chunk(payload: object): string {
    return `data: ${JSON.stringify({
      id: 'chatcmpl-credit-1',
      object: 'chat.completion.chunk',
      created: 1_794_700_000,
      model: UPSTREAM_MODEL_ID,
      ...payload,
    })}\n\n`;
  }

  function upstreamStreamsWithUsage(usage: object | null): void {
    upstream.reply({
      kind: 'stream',
      events:
        chunk({ choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: null }] }) +
        chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
        chunk({ choices: [], ...(usage === null ? {} : { usage }) }) +
        'data: [DONE]\n\n',
    });
  }

  async function writtenUsageLog() {
    const deadline = Date.now() + WORKER_WRITE_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const [usageLog] = await db.select().from(usageLogs);
      if (usageLog) {
        return usageLog;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('The worker wrote no Usage Log');
  }

  it('records what WorkBuddy charged in credits as Usage Metadata', async () => {
    upstreamStreamsWithUsage({
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      credit: 0,
    });

    await chat(CHAT_REQUEST).expect(200);

    expect((await writtenUsageLog()).metadata).toEqual({ type: 'workbuddy', creditCost: 0 });
  });

  it('keeps the Provider flag when the upstream reported no credit', async () => {
    upstreamStreamsWithUsage({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });

    await chat(CHAT_REQUEST).expect(200);

    expect((await writtenUsageLog()).metadata).toEqual({ type: 'workbuddy', creditCost: null });
  });

  it('writes no Usage Metadata for a Provider with no credit bookkeeping', async () => {
    const [{ id: otherModelId }] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'plain' })
      .returning({ id: models.id });
    await addOpenAiChatRoute(app, db, otherModelId, {
      baseUrl: upstream.baseUrl,
      providerSlug: 'acme-plain',
      priority: 0,
    });
    upstreamStreamsWithUsage({ prompt_tokens: 10, completion_tokens: 5, credit: 12.5 });

    await chat({ ...CHAT_REQUEST, model: 'plain' }).expect(200);

    expect((await writtenUsageLog()).metadata).toBeNull();
  });
});
