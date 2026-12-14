import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import { providers, providerAccounts } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { storedOauthTokens } from '@/upstream/models/provider-account';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import type { Database } from '@/db/schemas/relations';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { insertApiKey, insertPerchModel, UPSTREAM_KEY } from '@tests/support/inference';
import { createTestApp } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const PERCH_SSE = [
  'data: {"type":"reasoning_delta","text":"Thinking."}',
  '',
  'data: {"type":"answer_delta","text":"Hello "}',
  '',
  'data: {"type":"answer_delta","text":"there."}',
  '',
  'data: {"type":"done","finishReason":"stop","model":"Qwen/Qwen3.8-Max","usage":{"inputTokens":9,"outputTokens":3,"cachedInputTokens":0}}',
  '',
].join('\n');

const PERCH_QUIRKS = {
  fixedHeaders: {
    accept: 'text/event-stream',
    'user-agent': 'perchai-cli/2.4.149',
    'x-perch-locale': 'en',
  },
};

describe('The Perch upstream protocol (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let apiKey: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  function chat(stream = true) {
    return chatClient
      .post('/v1/chat/completions')
      .set('authorization', `Bearer ${apiKey}`)
      .send({ model: 'smart', messages: [{ role: 'user', content: 'Hello' }], stream });
  }

  async function streamFrames(frames: Record<string, unknown>[], stream = false) {
    await insertPerchModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.origin,
    });
    upstream.reply({
      kind: 'stream',
      events: frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''),
    });
    return chat(stream).expect(200);
  }

  async function expiredAccount() {
    const { providerId, providerAccountId } = await insertPerchModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.origin,
    });
    await db
      .update(providers)
      .set({
        credentialKinds: ['oauth-login'],
        oauthLogin: { flow: 'perch', appUrl: upstream.origin },
      })
      .where(eq(providers.id, providerId));
    await db
      .update(providerAccounts)
      .set({
        credentialKind: 'oauth-login',
        oauthDeviceId: 'fake-device',
        encryptedKey: null,
        keyLastFour: null,
        ...storedOauthTokens(
          app.get(ProviderKeyCipher),
          { accessToken: 'fake-expired', refreshToken: 'fake-refresh', expiresInSeconds: 60 },
          new Date(0),
        ),
      })
      .where(eq(providerAccounts.id, providerAccountId));
    await app.get(SnapshotService).changed();
    upstream.reply({
      kind: 'json',
      status: 200,
      body: { ok: true, supabaseUrl: upstream.origin, supabaseAnonKey: 'fake-public' },
    });
    return providerAccountId;
  }

  it.each([
    { status: 400, error: 'invalid_grant', enabled: false },
    { status: 503, error: 'unavailable', enabled: true },
  ])(
    'keeps the correct account state after a $status refresh error',
    async ({ status, error, enabled }) => {
      const id = await expiredAccount();
      upstream.reply({ kind: 'json', status, body: { error } });

      await chat().expect(502);

      const [account] = await db
        .select({ enabled: providerAccounts.isEnabled })
        .from(providerAccounts)
        .where(eq(providerAccounts.id, id));
      expect(account.enabled).toBe(enabled);
      expect(upstream.requests.some((item) => item.path.endsWith('/model-call'))).toBe(false);
    },
  );

  it('refreshes an expired test session once and reuses the renewed account', async () => {
    await expiredAccount();
    upstream.reply({
      kind: 'json',
      status: 200,
      body: { access_token: 'fake-renewed', refresh_token: 'fake-rotated', expires_in: 3600 },
    });
    for (let i = 0; i < 2; i++) {
      upstream.reply({ kind: 'stream', events: PERCH_SSE });
      await chat().expect(200);
      expect(upstream.lastRequest.headers.authorization).toBe('Bearer fake-renewed');
    }
    expect(upstream.requests.map((item) => item.path)).toEqual([
      '/api/perch-terminal/cli-auth/config',
      '/auth/v1/token?grant_type=refresh_token',
      '/api/perch-terminal/model-call',
      '/api/perch-terminal/model-call',
    ]);
  });

  it('ends a restarted stream with an error and discards later output', async () => {
    const response = await streamFrames(
      [
        { type: 'answer_delta', text: 'First' },
        { type: 'stream_restart' },
        { type: 'answer_delta', text: 'Second' },
        { type: 'done', finishReason: 'stop' },
      ],
      true,
    );
    expect(response.text).toContain('First');
    expect(response.text).not.toContain('Second');
    expect(response.text.trim().split('\n\n').at(-1)).toContain('"code":"upstream_error"');
  });

  it('assembles tool arguments split across frames', async () => {
    const response = await streamFrames([
      { type: 'tool_call_delta', index: 0, id: 'call_1', name: 'weather', arguments: '{"city":' },
      { type: 'tool_call_delta', index: 0, delta: '"Paris"}' },
      { type: 'tool_use_end' },
      { type: 'done', finishReason: 'tool_use' },
    ]);
    expect(response.body.choices).toMatchObject([
      {
        finish_reason: 'tool_calls',
        message: {
          tool_calls: [
            { id: 'call_1', function: { name: 'weather', arguments: '{"city":"Paris"}' } },
          ],
        },
      },
    ]);
  });

  it('returns a final answer supplied only in done', async () => {
    const response = await streamFrames([{ type: 'done', text: 'Hello', finishReason: 'stop' }]);
    expect(response.body.choices[0].message.content).toBe('Hello');
  });

  it('does not repeat the answer when done echoes all deltas', async () => {
    const response = await streamFrames([
      { type: 'answer_delta', text: 'Hel' },
      { type: 'answer_delta', text: 'lo' },
      { type: 'done', text: 'Hello', finishReason: 'stop' },
    ]);
    expect(response.body.choices[0].message.content).toBe('Hello');
  });

  it('wraps the request in the nested envelope the Perch client sends', async () => {
    await insertPerchModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.baseUrl,
      quirks: PERCH_QUIRKS,
    });
    upstream.reply({ kind: 'stream', events: PERCH_SSE });

    await chat().expect(200);

    expect(upstream.lastRequest.path).toBe('/v1/api/perch-terminal/model-call');
    expect(upstream.lastRequest.body).toMatchObject({
      lane: 'chat',
      strictManual: false,
      preferredModelId: null,
      avoidModelIds: [],
      attribution: null,
      clientSurface: 'cli',
      manualModelOptionId: 'acme-large-2026',
    });
    expect(upstream.lastRequest.body).toHaveProperty(['request', 'messages', 0], {
      role: 'user',
      content: 'Hello',
    });
  });

  it('addresses a Roost tier as roostModelChoice rather than a model option', async () => {
    await insertPerchModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.baseUrl,
      upstreamModelId: 'perch-pro',
      quirks: PERCH_QUIRKS,
    });
    upstream.reply({ kind: 'stream', events: PERCH_SSE });

    await chat().expect(200);

    expect(upstream.lastRequest.body).toMatchObject({ roostModelChoice: 'pro' });
    expect(upstream.lastRequest.body).not.toHaveProperty('manualModelOptionId');
  });

  it('sends the headers a Perch client sends and nothing else', async () => {
    await insertPerchModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.baseUrl,
      quirks: PERCH_QUIRKS,
    });
    upstream.reply({ kind: 'stream', events: PERCH_SSE });

    await chat().expect(200);

    const headers = upstream.lastRequest.headers;
    expect(headers.authorization).toBe(`Bearer ${UPSTREAM_KEY}`);
    expect(headers.accept).toBe('text/event-stream');
    expect(headers['x-perch-locale']).toBe('en');
    expect(headers['user-agent']).toBe('perchai-cli/2.4.149');
    expect(headers['x-perch-call-delta']).toBeUndefined();
    expect(headers['x-perch-turn-ticket']).toBeUndefined();
    expect(headers.origin).toBeUndefined();
    expect(headers.referer).toBeUndefined();
  });

  it('answers the client in Chat Completions shape from the Perch frames', async () => {
    await insertPerchModel(app, db, {
      modelName: 'smart',
      personaEnabled: false,
      baseUrl: upstream.baseUrl,
      quirks: PERCH_QUIRKS,
    });
    upstream.reply({ kind: 'stream', events: PERCH_SSE });

    const response = await chat().expect(200);

    expect(response.text).toContain('Hello ');
    expect(response.text).toContain('there.');
    expect(response.text).toContain('"finish_reason":"stop"');
  });
});
