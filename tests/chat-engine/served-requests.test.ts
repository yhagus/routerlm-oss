import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { startQueueWorker } from '@tests/support/chat-engine';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertOpenAiChatModel, UPSTREAM_KEY } from '@tests/support/inference';
import { createTestApp } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { writtenUsageLog } from '@tests/support/usage-logs';

const CHAT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: 'Hello' }] };
const FORGED_CLIENT_IP = '203.0.113.9';

describe('Chat requests the chat engine serves (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: INestApplicationContext;
  let chatClient: ChatClient;
  let upstream: FakeUpstream;
  let apiKey: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    worker = await startQueueWorker();
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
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
  });

  function chat() {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .set('User-Agent', 'served-requests-test')
      .send(CHAT_REQUEST);
  }

  it('leaves a Usage Log for a served request', async () => {
    await chat().expect(200);

    expect(await writtenUsageLog(db)).toMatchObject({
      httpStatus: 200,
      modelName: 'smart',
      clientProtocol: 'openai-chat',
      isStreamed: false,
      userAgent: 'served-requests-test',
      outputTokens: 40,
    });
  });

  it('sends the upstream the Provider Account key Nest encrypted', async () => {
    await chat().expect(200);

    expect(upstream.lastRequest.headers.authorization).toBe(`Bearer ${UPSTREAM_KEY}`);
  });

  it('records the socket address, ignoring a forged X-Forwarded-For from an untrusted client', async () => {
    await chat().set('X-Forwarded-For', FORGED_CLIENT_IP).expect(200);

    const usageLog = await writtenUsageLog(db);
    expect(usageLog.clientIp).toMatch(/127\.0\.0\.1|::1/);
  });
});
