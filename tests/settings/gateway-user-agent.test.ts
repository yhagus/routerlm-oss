import type { NestNodeApplication } from '@nestjs/platform-node';
import { SettingsStore } from '@/settings/providers/settings-store';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { GATEWAY_USER_AGENT } from '@/libs/models/gateway-version';
import type { Database } from '@/db/schemas/relations';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertApiKey, insertOpenAiChatModel, setProviderQuirks } from '@tests/support/inference';
import { createTestApp } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const SUCCESS = {
  kind: 'json' as const,
  status: 200,
  body: JSON.parse(openAiChatFixture('upstream-response-tool-call.json')),
};

describe('The gateway User-Agent setting (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let apiKey: string;
  let providerId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    ({ providerId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.baseUrl,
    }));
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterEach(async () => {
    await app.get(SettingsStore).reset('identifyGatewayUpstream');
    await app.get(SnapshotService).changed();
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  function ask() {
    return chatClient
      .post('/v1/chat/completions')
      .set('authorization', `Bearer ${apiKey}`)
      .send({
        model: 'smart',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false,
      });
  }

  it('identifies the gateway by default', async () => {
    upstream.reply(SUCCESS);

    await ask().expect(200);

    expect(upstream.lastRequest.headers['user-agent']).toBe(GATEWAY_USER_AGENT);
  });

  it('sends an empty User-Agent once the setting is off, because undici would name itself', async () => {
    await app.get(SettingsStore).write('identifyGatewayUpstream', false);
    await app.get(SnapshotService).changed();
    upstream.reply(SUCCESS);

    await ask().expect(200);

    expect(upstream.lastRequest.headers['user-agent']).toBe('');
  });

  it('lets a Provider name its own User-Agent over the gateway one', async () => {
    await setProviderQuirks(app, db, providerId, {
      fixedHeaders: { 'user-agent': 'perchai-cli/2.4.149' },
    });
    upstream.reply(SUCCESS);

    await ask().expect(200);

    expect(upstream.lastRequest.headers['user-agent']).toBe('perchai-cli/2.4.149');
  });
});
