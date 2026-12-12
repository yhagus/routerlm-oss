import { randomUUID } from 'node:crypto';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { AffinityList } from '@/affinities/models/affinities';
import type { Database } from '@/db/schemas/relations';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { type FakeReply, FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import {
  addProviderAccount,
  insertApiKey,
  insertOpenAiChatModel,
  UPSTREAM_KEY,
  UPSTREAM_MODEL_ID,
} from '@tests/support/inference';
import { forgetAffinities } from '@tests/support/redis-state';
import { createTestApp, setUpFirstUser, signInNewTenant } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };
const SECOND_KEY = 'sk-second-secret-1234567890';
const TEXT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: 'Hi' }] };
const ANSWER: Record<string, unknown> = JSON.parse(
  openAiChatFixture('upstream-response-tool-call.json'),
);
const SUCCESS: FakeReply = { kind: 'json', status: 200, body: ANSWER };
const PROMPT_TOKENS = 100;
const RATE_LIMITED: FakeReply = { kind: 'json', status: 429, body: { error: 'slow down' } };
const MS_PER_MINUTE = 60_000;
const CONVERSATION_ID = /^[0-9a-f]{8}$/;

interface Served {
  apiKeyId: string;
  apiKey: string;
  providerAccountId: string;
}

describe('Affinities API (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let adaCookie: string;
  let providerId: string;
  let upstreamModelId: string;
  let accountIdsByCredential: Map<string, string>;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await forgetAffinities(app);
    await deleteAllUpstreamData(app);
    await truncateTables(app, sql.raw('api_keys'));
    const inserted = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    });
    providerId = inserted.providerId;
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    accountIdsByCredential = new Map([
      [UPSTREAM_KEY, inserted.providerAccountId],
      [SECOND_KEY, secondAccountId],
    ]);
    upstreamModelId =
      (await db.query.upstreamModels.findFirst({ columns: { id: true } }))?.id ?? '';
    adaCookie = await setUpFirstUser(app, ADA);
    await request(app.getHttpServer())
      .delete('/api/settings/affinity-idle-time')
      .set('Cookie', adaCookie)
      .expect(200);
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  function servingAccountId(): string {
    const credential = String(upstream.lastRequest.headers.authorization).replace('Bearer ', '');
    return accountIdsByCredential.get(credential) ?? '';
  }

  async function chat(apiKey: string): Promise<void> {
    await chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send(TEXT_REQUEST)
      .expect(200);
  }

  function replyReadingCache(cachedTokens: number): void {
    upstream.reply({
      kind: 'json',
      status: 200,
      body: {
        ...ANSWER,
        usage: {
          prompt_tokens: PROMPT_TOKENS,
          completion_tokens: 10,
          prompt_tokens_details: { cached_tokens: cachedTokens },
        },
      },
    });
  }

  async function servedApiKey(): Promise<Served> {
    const { key: apiKey, id: apiKeyId } = await insertApiKey(app, db);
    upstream.reply(SUCCESS);
    await chat(apiKey);
    return { apiKey, apiKeyId, providerAccountId: servingAccountId() };
  }

  async function moveBinding({ apiKey, providerAccountId }: Served): Promise<string> {
    const [boundCredential] = [...accountIdsByCredential].find(
      ([, accountId]) => accountId === providerAccountId,
    ) ?? [''];
    upstream.replyWithCredential(boundCredential, RATE_LIMITED);
    upstream.reply(SUCCESS);
    await chat(apiKey);
    return servingAccountId();
  }

  async function affinities(query = '', target = app): Promise<AffinityList> {
    const response = await request(target.getHttpServer())
      .get(`/api/affinities${query}`)
      .set('Cookie', adaCookie)
      .expect(200);
    return response.body;
  }

  function apiKeyIdsOf(list: AffinityList): string[] {
    return list.affinities.map((row) =>
      row.owner.kind === 'api-key' ? row.owner.apiKeyId : row.owner.userId,
    );
  }

  it("lists only the signed-in User's Affinities", async () => {
    await servedApiKey();
    const grace = await signInNewTenant(app, adaCookie, GRACE);

    const response = await request(app.getHttpServer())
      .get('/api/affinities')
      .set('Cookie', grace.cookie)
      .expect(200);

    expect(response.body).toEqual({ available: true, affinities: [] });
    expect((await affinities()).affinities).toHaveLength(1);
  });

  it('lists each binding in use with its owner, Upstream Model, Provider Account and state, latest first', async () => {
    const first = await servedApiKey();
    const second = await servedApiKey();

    const list = await affinities();

    expect(list.available).toBe(true);
    expect(apiKeyIdsOf(list)).toEqual([second.apiKeyId, first.apiKeyId]);
    const [latest] = list.affinities;
    expect(latest).toMatchObject({
      owner: { kind: 'api-key', apiKeyId: second.apiKeyId, apiKeyName: 'client', customer: null },
      upstreamModel: { id: upstreamModelId, name: UPSTREAM_MODEL_ID },
      provider: { id: providerId, name: 'Acme', slug: 'acme-smart' },
      providerAccount: { id: second.providerAccountId },
      conversationId: expect.stringMatching(CONVERSATION_ID),
      state: 'home',
    });
    expect(Date.parse(latest.expiresAt) - Date.parse(latest.lastUsedAt)).toBe(60 * MS_PER_MINUTE);
  });

  it('filters by API Key, Provider, Provider Account and state', async () => {
    const moved = await servedApiKey();
    const home = await servedApiKey();
    const movedToAccountId = await moveBinding(moved);

    expect(apiKeyIdsOf(await affinities(`?apiKeyId=${home.apiKeyId}`))).toEqual([home.apiKeyId]);
    expect(apiKeyIdsOf(await affinities('?state=moved'))).toEqual([moved.apiKeyId]);
    expect(apiKeyIdsOf(await affinities('?state=home'))).toEqual([home.apiKeyId]);
    const onMovedToAccount = await affinities(`?providerAccountId=${movedToAccountId}`);
    expect(apiKeyIdsOf(onMovedToAccount)).toContain(moved.apiKeyId);
    expect(new Set(onMovedToAccount.affinities.map((row) => row.providerAccount.id))).toEqual(
      new Set([movedToAccountId]),
    );
    expect(apiKeyIdsOf(await affinities(`?providerId=${providerId}`))).toHaveLength(2);
    expect(await affinities(`?providerId=${randomUUID()}`)).toEqual({
      available: true,
      affinities: [],
    });
  });

  it('keeps the expiry a binding was given when the idle time changes, until its next request', async () => {
    const served = await servedApiKey();
    const [before] = (await affinities()).affinities;

    await request(app.getHttpServer())
      .put('/api/settings/affinity-idle-time')
      .set('Cookie', adaCookie)
      .send({ minutes: 5 })
      .expect(200);
    const [unchanged] = (await affinities()).affinities;
    upstream.reply(SUCCESS);
    await chat(served.apiKey);
    const [renewed] = (await affinities()).affinities;

    expect(unchanged.expiresAt).toBe(before.expiresAt);
    expect(Date.parse(renewed.expiresAt) - Date.parse(renewed.lastUsedAt)).toBe(5 * MS_PER_MINUTE);
  });

  it('flags a Conversation whose cache reads stopped as a Broken cache, with its Cache hit ratio', async () => {
    const { key: apiKey } = await insertApiKey(app, db);
    replyReadingCache(90);
    await chat(apiKey);
    replyReadingCache(90);
    await chat(apiKey);
    replyReadingCache(0);
    await chat(apiKey);

    const [row] = (await affinities()).affinities;

    expect(row).toMatchObject({ cacheHitRatio: 0.6, cacheBroken: true });
  });

  it('clears the Broken cache flag once a later request reads the cache again', async () => {
    const { key: apiKey } = await insertApiKey(app, db);
    replyReadingCache(50);
    await chat(apiKey);
    replyReadingCache(0);
    await chat(apiKey);
    replyReadingCache(100);
    await chat(apiKey);

    const [row] = (await affinities()).affinities;

    expect(row).toMatchObject({ cacheHitRatio: 0.5, cacheBroken: false });
  });

  it('has no Cache hit ratio and no Broken cache while the upstream reports no token counts', async () => {
    const { key: apiKey } = await insertApiKey(app, db);
    upstream.reply({ kind: 'json', status: 200, body: { ...ANSWER, usage: undefined } });
    await chat(apiKey);

    const [row] = (await affinities()).affinities;

    expect(row).toMatchObject({ cacheHitRatio: null, cacheBroken: false });
  });

  it('says Affinities are unavailable while Redis is unreachable', async () => {
    await servedApiKey();
    const { app: gateway } = await createTestApp();
    try {
      gateway.get(RedisConnection).client.disconnect();

      expect(await affinities('', gateway)).toEqual({ available: false, affinities: [] });
    } finally {
      await gateway.close();
    }
  });

  it('rejects an unknown state, and a caller without a dashboard session', async () => {
    await request(app.getHttpServer())
      .get('/api/affinities?state=lost')
      .set('Cookie', adaCookie)
      .expect(400);
    await request(app.getHttpServer()).get('/api/affinities').expect(401);
  });
});
