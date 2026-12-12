import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { providerAccounts, upstreamModels } from '@/db/schemas';
import { BackgroundWork } from '@/libs/providers/background-work';
import type { Database } from '@/db/schemas/relations';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { LOCAL_COPY_MAX_AGE_MS } from '@/upstream/providers/cooldown-store';
import { type FakeReply, FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import {
  addProviderAccount,
  insertApiKey,
  insertApiKeyOwnedBy,
  insertOpenAiChatModel,
  UPSTREAM_KEY,
} from '@tests/support/inference';
import { portOf } from '@tests/support/port-of';
import {
  endCooldownElsewhere,
  forgetAffinities,
  forgetConcurrencySlots,
  startCooldownElsewhere,
  storedAffinities,
} from '@tests/support/redis-state';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData, insertRouteTo } from '@tests/support/upstream';
import { insertTenant } from '@tests/support/workspace-owner';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const SECOND_KEY = 'sk-second-secret-1234567890';
const LIN_KEY = 'sk-lin-secret-1234567890';
const LIN_SECOND_KEY = 'sk-lin-second-secret-1234567890';
const LOWER_TIER_KEY = 'sk-lower-tier-secret-1234567890';
const OPENING: ChatMessage[] = [{ role: 'user', content: 'Hi' }];
const SUCCESS_BODY: unknown = JSON.parse(openAiChatFixture('upstream-response-tool-call.json'));
const SUCCESS: FakeReply = { kind: 'json', status: 200, body: SUCCESS_BODY };
const SPREAD_API_KEY_COUNT = 16;
const SPREAD_CONVERSATION_COUNT = 16;
const COOLDOWN_MS = 60_000;
const GRACE_SECONDS = 1;
const GRACE_MS = GRACE_SECONDS * 1000;
const GRACE_TOLERANCE_MS = 100;
const LONG_GRACE_SECONDS = 30;
const WHILE_IN_GRACE_MS = 300;
const ADA = { email: 'ada@example.com', password: "ada's password" };

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

function conversationOpenings(count: number): ChatMessage[][] {
  return Array.from({ length: count }, (_, index) => [
    { role: 'user', content: `Task ${index}: fix the failing build` },
  ]);
}

function laterTurnOf(opening: ChatMessage[]): ChatMessage[] {
  return [
    ...opening,
    { role: 'assistant', content: 'Which build?' },
    { role: 'user', content: 'The nightly one' },
  ];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface HeldReply {
  reply: FakeReply;
  answer: () => void;
}

function heldReply(): HeldReply {
  let answer = (): void => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  return {
    reply: { kind: 'json', status: 200, body: SUCCESS_BODY, onReceived: () => answered },
    answer,
  };
}

describe('Affinity (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let upstream: FakeUpstream;
  let baseUrl: string;
  let providerId: string;
  let primaryAccountId: string;
  let adaCookie: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    upstream = await FakeUpstream.start();
    chatClient = await startChatClient(app);
    baseUrl = chatClient.baseUrl;
  });

  beforeEach(async () => {
    upstream.reset();
    await forgetAffinities(app);
    await forgetConcurrencySlots(app);
    await deleteAllUpstreamData(app);
    adaCookie = await setUpFirstUser(app, ADA);
    ({ providerId, providerAccountId: primaryAccountId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    }));
    await request(app.getHttpServer())
      .delete('/api/settings/affinity-grace')
      .set('Cookie', adaCookie)
      .expect(200);
  });

  afterAll(async () => {
    await upstream.close();
    await chatClient.stop();
    await app.close();
  });

  function chat(apiKey: string, messages = OPENING, gateway = baseUrl): Promise<Response> {
    return fetch(`${gateway}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'smart', messages }),
    });
  }

  async function untilUpstreamReceived(count: number): Promise<void> {
    while (upstream.requests.length < count) {
      await sleep(10);
    }
  }

  function lastCredentialSentUpstream(): string {
    return String(upstream.lastRequest.headers.authorization).replace('Bearer ', '');
  }

  async function servingCredential(
    apiKey: string,
    messages = OPENING,
    gateway = baseUrl,
  ): Promise<string> {
    upstream.reply(SUCCESS);
    const response = await chat(apiKey, messages, gateway);
    expect(response.status).toBe(200);
    return lastCredentialSentUpstream();
  }

  async function servingCredentials(apiKeys: string[], gateway = baseUrl): Promise<string[]> {
    const credentials: string[] = [];
    for (const apiKey of apiKeys) {
      credentials.push(await servingCredential(apiKey, OPENING, gateway));
    }
    return credentials;
  }

  async function credentialsServingConversations(
    apiKey: string,
    conversations: ChatMessage[][],
  ): Promise<string[]> {
    const credentials: string[] = [];
    for (const messages of conversations) {
      credentials.push(await servingCredential(apiKey, messages));
    }
    return credentials;
  }

  async function insertApiKeys(count: number): Promise<string[]> {
    const keys: string[] = [];
    for (let index = 0; index < count; index++) {
      keys.push((await insertApiKey(app, db)).key);
    }
    return keys;
  }

  async function insertApiKeysOwnedBy(userId: string, count: number): Promise<string[]> {
    const keys: string[] = [];
    for (let index = 0; index < count; index++) {
      keys.push((await insertApiKeyOwnedBy(app, db, userId)).key);
    }
    return keys;
  }

  async function limitProviderAccount(id: string, concurrencyLimit: number): Promise<void> {
    await db.update(providerAccounts).set({ concurrencyLimit }).where(eq(providerAccounts.id, id));
    await app.get(SnapshotService).changed();
  }

  async function setAffinityGrace(seconds: number): Promise<void> {
    await request(app.getHttpServer())
      .put('/api/settings/affinity-grace')
      .set('Cookie', adaCookie)
      .send({ seconds })
      .expect(200);
  }

  async function startCooldownsElsewhere(...accountIds: string[]): Promise<void> {
    for (const accountId of accountIds) {
      await startCooldownElsewhere(app, accountId, Date.now() + COOLDOWN_MS);
    }
    await sleep(LOCAL_COPY_MAX_AGE_MS);
  }

  async function endCooldownsElsewhere(...accountIds: string[]): Promise<void> {
    for (const accountId of accountIds) {
      await endCooldownElsewhere(app, accountId);
    }
    await sleep(LOCAL_COPY_MAX_AGE_MS);
  }

  it('spreads API Keys across equal-priority Provider Accounts and keeps each on its own', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const apiKeys = await insertApiKeys(SPREAD_API_KEY_COUNT);

    const first = await servingCredentials(apiKeys);
    const second = await servingCredentials(apiKeys);

    expect(new Set(first)).toEqual(new Set([UPSTREAM_KEY, SECOND_KEY]));
    expect(second).toEqual(first);
  });

  it("spreads a tenant's API Keys across only the tenant's own Provider Accounts on a shared Upstream Model", async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const linId = await insertTenant(app, 'lin@example.com');
    await addProviderAccount(app, db, providerId, { key: LIN_KEY, priority: 0, userId: linId });
    await addProviderAccount(app, db, providerId, {
      key: LIN_SECOND_KEY,
      priority: 0,
      userId: linId,
    });
    const [sharedUpstreamModel] = await db
      .select({ id: upstreamModels.id })
      .from(upstreamModels)
      .where(eq(upstreamModels.providerId, providerId));
    await insertRouteTo(app, db, sharedUpstreamModel.id, 'smart', linId);
    const linApiKeys = await insertApiKeysOwnedBy(linId, SPREAD_API_KEY_COUNT);

    const credentials = await servingCredentials(linApiKeys);

    expect(new Set(credentials)).toEqual(new Set([LIN_KEY, LIN_SECOND_KEY]));
  });

  it('spreads the Conversations of one API Key across equal-priority Provider Accounts', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const [apiKey] = await insertApiKeys(1);
    const openings = conversationOpenings(SPREAD_CONVERSATION_COUNT);

    const credentials = await credentialsServingConversations(apiKey, openings);

    expect(new Set(credentials)).toEqual(new Set([UPSTREAM_KEY, SECOND_KEY]));
  });

  it('keeps the later turns of each Conversation on the Provider Account its first turn reached', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const [apiKey] = await insertApiKeys(1);
    const openings = conversationOpenings(SPREAD_CONVERSATION_COUNT);

    const firstTurns = await credentialsServingConversations(apiKey, openings);
    const laterTurns = await credentialsServingConversations(apiKey, openings.map(laterTurnOf));

    expect(laterTurns).toEqual(firstTurns);
  });

  it('binds a Conversation whose history the client rewrote as a new Conversation', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const [apiKey] = await insertApiKeys(1);
    const [opening] = conversationOpenings(1);
    const compacted: ChatMessage[] = [
      { role: 'user', content: 'Summary of the work so far: the nightly build fails' },
      { role: 'user', content: 'Carry on' },
    ];

    await servingCredential(apiKey, laterTurnOf(opening));
    await servingCredential(apiKey, compacted);
    await app.get(BackgroundWork).settle();

    const conversationIds = (await storedAffinities(app)).map((stored) => stored.conversationId);
    expect(new Set(conversationIds).size).toBe(2);
  });

  it('keeps sending every API Key to the first Provider Account when priorities differ', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 1 });
    const apiKeys = await insertApiKeys(SPREAD_API_KEY_COUNT);

    const credentials = await servingCredentials(apiKeys);

    expect(new Set(credentials)).toEqual(new Set([UPSTREAM_KEY]));
  });

  it('moves the binding when its Provider Account goes into Cooldown, and keeps it there after recovery', async () => {
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    const [apiKey] = await insertApiKeys(1);
    const homeCredential = await servingCredential(apiKey);
    const homeAccountId = homeCredential === UPSTREAM_KEY ? primaryAccountId : secondAccountId;
    const otherCredential = homeCredential === UPSTREAM_KEY ? SECOND_KEY : UPSTREAM_KEY;

    await startCooldownsElsewhere(homeAccountId);
    const duringCooldown = await servingCredential(apiKey);
    await endCooldownsElsewhere(homeAccountId);
    const afterRecovery = await servingCredential(apiKey);

    expect(duringCooldown).toBe(otherCredential);
    expect(afterRecovery).toBe(otherCredential);
  });

  it('serves a request elsewhere once when the bound Provider Account is at its Concurrency Limit, without moving the binding', async () => {
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    await limitProviderAccount(primaryAccountId, 1);
    await limitProviderAccount(secondAccountId, 1);
    const { key: apiKey, id: apiKeyId } = await insertApiKey(app, db);
    const homeCredential = await servingCredential(apiKey);
    const homeAccountId = homeCredential === UPSTREAM_KEY ? primaryAccountId : secondAccountId;
    const otherCredential = homeCredential === UPSTREAM_KEY ? SECOND_KEY : UPSTREAM_KEY;
    const held = heldReply();
    upstream.replyWithCredential(homeCredential, held.reply);
    upstream.replyWithCredential(otherCredential, SUCCESS);

    const heldResponse = chat(apiKey);
    await untilUpstreamReceived(2);
    const spilled = await chat(apiKey);
    const spilledCredential = lastCredentialSentUpstream();
    const bindingsAfterSpill = await storedAffinities(app);
    held.answer();
    await heldResponse;

    expect(spilled.status).toBe(200);
    expect(spilledCredential).toBe(otherCredential);
    expect(bindingsAfterSpill).toMatchObject([
      { owner: { kind: 'api-key', apiKeyId }, providerAccountId: homeAccountId, state: 'home' },
    ]);
  });

  it('waits for the bound Provider Account during the Affinity grace when its slot frees in time', async () => {
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    await limitProviderAccount(primaryAccountId, 1);
    await limitProviderAccount(secondAccountId, 1);
    await setAffinityGrace(LONG_GRACE_SECONDS);
    const [apiKey] = await insertApiKeys(1);
    const homeCredential = await servingCredential(apiKey);
    const otherCredential = homeCredential === UPSTREAM_KEY ? SECOND_KEY : UPSTREAM_KEY;
    const held = heldReply();
    upstream.replyWithCredential(homeCredential, held.reply);
    upstream.replyWithCredential(homeCredential, SUCCESS);
    upstream.replyWithCredential(otherCredential, SUCCESS);

    const heldResponse = chat(apiKey);
    await untilUpstreamReceived(2);
    const waitingResponse = chat(apiKey);
    await sleep(WHILE_IN_GRACE_MS);
    const receivedDuringGrace = upstream.requests.length;
    held.answer();
    await heldResponse;
    const waited = await waitingResponse;

    expect(receivedDuringGrace).toBe(2);
    expect(waited.status).toBe(200);
    expect(lastCredentialSentUpstream()).toBe(homeCredential);
  });

  it('serves a request elsewhere once the Affinity grace runs out, without moving the binding', async () => {
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    await limitProviderAccount(primaryAccountId, 1);
    await limitProviderAccount(secondAccountId, 1);
    await setAffinityGrace(GRACE_SECONDS);
    const { key: apiKey, id: apiKeyId } = await insertApiKey(app, db);
    const homeCredential = await servingCredential(apiKey);
    const homeAccountId = homeCredential === UPSTREAM_KEY ? primaryAccountId : secondAccountId;
    const otherCredential = homeCredential === UPSTREAM_KEY ? SECOND_KEY : UPSTREAM_KEY;
    const held = heldReply();
    upstream.replyWithCredential(homeCredential, held.reply);
    upstream.replyWithCredential(otherCredential, SUCCESS);

    const heldResponse = chat(apiKey);
    await untilUpstreamReceived(2);
    const spillStartedMs = performance.now();
    const spilled = await chat(apiKey);
    const spillTookMs = performance.now() - spillStartedMs;
    const spilledCredential = lastCredentialSentUpstream();
    const bindingsAfterSpill = await storedAffinities(app);
    held.answer();
    await heldResponse;

    expect(spilled.status).toBe(200);
    expect(spilledCredential).toBe(otherCredential);
    expect(spillTookMs).toBeGreaterThanOrEqual(GRACE_MS - GRACE_TOLERANCE_MS);
    expect(bindingsAfterSpill).toMatchObject([
      { owner: { kind: 'api-key', apiKeyId }, providerAccountId: homeAccountId, state: 'home' },
    ]);
  });

  it('leaves the binding in its Priority Tier when a lower tier answers', async () => {
    const secondAccountId = await addProviderAccount(app, db, providerId, {
      key: SECOND_KEY,
      priority: 0,
    });
    await addProviderAccount(app, db, providerId, { key: LOWER_TIER_KEY, priority: 1 });
    const { key: apiKey, id: apiKeyId } = await insertApiKey(app, db);
    const homeCredential = await servingCredential(apiKey);
    const homeAccountId = homeCredential === UPSTREAM_KEY ? primaryAccountId : secondAccountId;

    await startCooldownsElsewhere(primaryAccountId, secondAccountId);
    const servedBy = await servingCredential(apiKey);

    expect(servedBy).toBe(LOWER_TIER_KEY);
    expect(await storedAffinities(app)).toMatchObject([
      { owner: { kind: 'api-key', apiKeyId }, providerAccountId: homeAccountId, state: 'home' },
    ]);
  });

  it('keeps routing each API Key to the same Provider Account while Redis is unavailable', async () => {
    await addProviderAccount(app, db, providerId, { key: SECOND_KEY, priority: 0 });
    const apiKeys = await insertApiKeys(SPREAD_API_KEY_COUNT);
    const withRedis = await servingCredentials(apiKeys);
    const { app: gateway } = await createTestApp();
    try {
      const gatewayUrl = `http://127.0.0.1:${portOf((await gateway.listen(0, '127.0.0.1')).address())}`;
      gateway.get(RedisConnection).client.disconnect();

      const withoutRedis = await servingCredentials(apiKeys, gatewayUrl);

      expect(new Set(withoutRedis)).toEqual(new Set([UPSTREAM_KEY, SECOND_KEY]));
      expect(withoutRedis).toEqual(withRedis);
    } finally {
      await gateway.close();
    }
  });
});
