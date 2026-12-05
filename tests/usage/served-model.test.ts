import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import type { Database } from '@/db/schemas/relations';
import { upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  anthropicMessagesFixture,
  answeredByModel,
  FakeUpstream,
  openAiChatFixture,
  openAiResponsesFixture,
} from '@tests/support/fake-upstream';
import {
  ALL_CAPABILITIES,
  insertAnthropicMessagesModel,
  insertApiKey,
  insertOpenAiChatModel,
  insertOpenAiResponsesModel,
} from '@tests/support/inference';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import { writtenUsageLog } from '@tests/support/usage-logs';
import type { ChatClient } from '@tests/support/chat-client';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');
const { startChatClient } = await import('@tests/support/chat-client');

const MODEL_NAME = 'smart';
const CHAT_REQUEST = {
  model: MODEL_NAME,
  messages: [{ role: 'user', content: 'Which umbrella should I pack for Lisbon?' }],
};
const FLASH_MODEL_ID = 'acme-flash-2026';
const UNKNOWN_MODEL_ID = 'acme-mystery-2026';
const ROUTED_PRICES = { inputPrice: 3, outputPrice: 15, cacheReadPrice: 3, cacheWritePrice: 3 };
const FLASH_PRICES = {
  inputPrice: 0.15,
  outputPrice: 0.5,
  cacheReadPrice: 0.15,
  cacheWritePrice: 0.15,
};
const ONE_MILLION_TOKENS_EACH_WAY = { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 };

function chatCompletionAnsweredBy(servedModelName: string) {
  const body = JSON.parse(openAiChatFixture('upstream-response-tool-call.json'));
  return { ...body, model: servedModelName, usage: ONE_MILLION_TOKENS_EACH_WAY };
}

describe('Usage Logs: the Served Model (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let apiKey: string;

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

  async function insertChatModelWithFlashSibling(): Promise<void> {
    const { providerId } = await insertOpenAiChatModel(app, db, {
      modelName: MODEL_NAME,
      baseUrl: upstream.baseUrl,
    });
    await db.update(upstreamModels).set(ROUTED_PRICES);
    await db.insert(upstreamModels).values({
      providerId,
      upstreamModelId: FLASH_MODEL_ID,
      capabilities: ALL_CAPABILITIES,
      contextSize: 128_000,
      ...FLASH_PRICES,
    });
    await app.get(SnapshotService).changed();
  }

  it('records the Served Model of a chat completion and prices it as that Upstream Model, keeping the client model', async () => {
    await insertChatModelWithFlashSibling();
    upstream.reply({ kind: 'json', status: 200, body: chatCompletionAnsweredBy(FLASH_MODEL_ID) });

    const response = await chat(CHAT_REQUEST).expect(200);

    expect(response.body.model).toBe(MODEL_NAME);
    const usageLog = await writtenUsageLog(db);
    expect(usageLog).toMatchObject({
      upstreamModelName: 'acme-large-2026',
      servedModelName: FLASH_MODEL_ID,
    });
    expect(usageLog.cost).toBeCloseTo(0.65);
  });

  it('keeps the routed prices when the Served Model is no Upstream Model of the Provider', async () => {
    await insertChatModelWithFlashSibling();
    upstream.reply({ kind: 'json', status: 200, body: chatCompletionAnsweredBy(UNKNOWN_MODEL_ID) });

    await chat(CHAT_REQUEST).expect(200);

    const usageLog = await writtenUsageLog(db);
    expect(usageLog.servedModelName).toBe(UNKNOWN_MODEL_ID);
    expect(usageLog.cost).toBeCloseTo(18);
  });

  it('records the Served Model of a streamed chat completion', async () => {
    await insertOpenAiChatModel(app, db, { modelName: MODEL_NAME, baseUrl: upstream.baseUrl });
    const events = answeredByModel(
      openAiChatFixture('upstream-stream-tool-call.sse'),
      FLASH_MODEL_ID,
    );
    upstream.reply({ kind: 'stream', events });

    await chat({ ...CHAT_REQUEST, stream: true }).expect(200);

    expect((await writtenUsageLog(db)).servedModelName).toBe(FLASH_MODEL_ID);
  });

  it('records the Served Model of a Responses answer', async () => {
    await insertOpenAiResponsesModel(app, db, { modelName: MODEL_NAME, baseUrl: upstream.baseUrl });
    const body = JSON.parse(
      answeredByModel(openAiResponsesFixture('upstream-response-tool-call.json'), FLASH_MODEL_ID),
    );
    upstream.reply({ kind: 'json', status: 200, body });

    await chat(CHAT_REQUEST).expect(200);

    expect((await writtenUsageLog(db)).servedModelName).toBe(FLASH_MODEL_ID);
  });

  it('records the Served Model a streamed Anthropic message names at its start', async () => {
    await insertAnthropicMessagesModel(app, db, {
      modelName: MODEL_NAME,
      baseUrl: upstream.baseUrl,
    });
    const events = answeredByModel(
      anthropicMessagesFixture('upstream-stream-tool-call.sse'),
      FLASH_MODEL_ID,
    );
    upstream.reply({ kind: 'stream', events });

    await chat({ ...CHAT_REQUEST, stream: true }).expect(200);

    expect((await writtenUsageLog(db)).servedModelName).toBe(FLASH_MODEL_ID);
  });
});
