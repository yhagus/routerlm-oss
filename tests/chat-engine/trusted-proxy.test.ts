import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import { USAGE_QUEUE } from '@/queue/models/queue-names';
import type { Database } from '@/db/schemas/relations';
import type { ChatClient } from '@tests/support/chat-client';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertOpenAiChatModel } from '@tests/support/inference';
import { truncateTables } from '@tests/support/truncate';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { writtenUsageLog } from '@tests/support/usage-logs';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp } = await import('@tests/support/test-app');
const { startQueueWorker } = await import('@tests/support/chat-engine');
const { startChatClient } = await import('@tests/support/chat-client');

const TEST_CLIENT_ADDRESSES = '127.0.0.1,::1';
const FORWARDED_CLIENT_IP = '203.0.113.9';

describe('Chat requests from a trusted proxy (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: INestApplicationContext;
  let chatClient: ChatClient;
  let upstream: FakeUpstream;
  let apiKey: string;

  beforeAll(async () => {
    process.env.TRUST_PROXY = TEST_CLIENT_ADDRESSES;
    ({ app, db } = await createTestApp());
    worker = await startQueueWorker();
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    await untilUsageQueueIsDrained(app.get<Queue>(getQueueToken(USAGE_QUEUE)));
    await truncateTables(app, sql.raw('usage_logs'), worker);
    await deleteAllUpstreamData(app);
    await insertOpenAiChatModel(app, db, { modelName: 'smart', baseUrl: upstream.baseUrl });
    ({ key: apiKey } = await insertApiKey(app, db));
    upstream.reply({
      kind: 'json',
      status: 200,
      body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
    });
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await worker.close();
    await app.close();
    delete process.env.TRUST_PROXY;
  });

  it('records the X-Forwarded-For client IP a trusted proxy sends', async () => {
    await chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .set('X-Forwarded-For', FORWARDED_CLIENT_IP)
      .send({ model: 'smart', messages: [{ role: 'user', content: 'Hello' }] })
      .expect(200);

    expect((await writtenUsageLog(db)).clientIp).toBe(FORWARDED_CLIENT_IP);
  });
});
