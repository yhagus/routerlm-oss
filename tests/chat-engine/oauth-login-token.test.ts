import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { type FakeReply, FakeUpstream, type ReceivedRequest } from '@tests/support/fake-upstream';
import { insertOpenAiChatModel } from '@tests/support/inference';
import {
  ACCESS_TOKEN,
  addOauthLoginAccount,
  offerOauthLogin,
  refreshedTokensReply,
  TOKEN_PATH,
} from '@tests/support/kimi-oauth';
import {
  ACCOUNT_ID,
  accessToken,
  addCodexLoginAccount,
  offerCodexOauthLogin,
} from '@tests/support/openai-codex-oauth';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const GLOBAL_TOKEN_PATH = `/global${TOKEN_PATH}`;
const HOUR_SECONDS = 3600;
const SHORT_LIFETIME_SECONDS = 60;
const RENEWED = { accessToken: 'access-token-2', refreshToken: 'refresh-token-2' };
const SLOW_REFRESH_MS = 300;
const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const INVALID_GRANT: FakeReply = { kind: 'json', status: 400, body: { error: 'invalid_grant' } };
const UNKNOWN_ACCOUNT_ID = '0b9d2c1e-5f8a-4a57-9a43-2f6d1f3c8e10';

describe('Chat engine internal API: OAuth Login access token (e2e)', () => {
  let inference: NestNodeApplication;
  let admin: NestNodeApplication;
  let db: Database;
  let kimi: FakeUpstream;
  let providerId: string;
  let apiKeyAccountId: string;
  let operatorCookie: string;

  beforeAll(async () => {
    ({ app: inference, db } = await createTestApp(undefined, { role: 'inference' }));
    ({ app: admin } = await createTestApp(db, { role: 'admin' }));
    kimi = await FakeUpstream.start();
  });

  beforeEach(async () => {
    kimi.reset();
    await deleteAllUpstreamData(inference);
    operatorCookie = await setUpFirstUser(admin, OPERATOR);
    ({ providerId, providerAccountId: apiKeyAccountId } = await insertOpenAiChatModel(
      inference,
      db,
      {
        modelName: 'smart',
        baseUrl: kimi.baseUrl,
      },
    ));
    await offerOauthLogin(db, providerId, kimi.origin);
  });

  afterAll(async () => {
    await kimi.close();
    await admin.close();
    await inference.close();
  });

  function readToken(providerAccountId: string, body: object = {}): request.Test {
    return request(inference.getHttpServer())
      .post(`/internal/chat-engine/provider-accounts/${providerAccountId}/oauth-login-token`)
      .send(body);
  }

  async function listedAccount(providerAccountId: string): Promise<Record<string, unknown>> {
    const list = await request(admin.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', operatorCookie)
      .expect(200);
    return list.body.find((account: { id: string }) => account.id === providerAccountId);
  }

  function refreshes(): ReceivedRequest[] {
    return kimi.requests.filter((received) => received.path.endsWith(TOKEN_PATH));
  }

  it('answers the stored access token and its expiry without refreshing a fresh login', async () => {
    const accountId = await addOauthLoginAccount(inference, db, providerId, {
      lifetimeSeconds: HOUR_SECONDS,
    });
    const expiresAfter = Date.now() + (HOUR_SECONDS - 60) * 1000;

    const response = await readToken(accountId).expect(200);

    expect(response.body).toMatchObject({
      accessToken: ACCESS_TOKEN,
      identityHeaders: expect.objectContaining({ 'x-msh-device-id': expect.any(String) }),
      promptCacheKeyHeaderNames: [],
    });
    expect(Date.parse(response.body.expiresAt)).toBeGreaterThan(expiresAfter);
    expect(refreshes()).toHaveLength(0);
  });

  it('refreshes a login near its expiry once for calls that arrive together', async () => {
    const accountId = await addOauthLoginAccount(inference, db, providerId, {
      lifetimeSeconds: SHORT_LIFETIME_SECONDS,
    });
    kimi.replyTo(
      GLOBAL_TOKEN_PATH,
      refreshedTokensReply({ ...RENEWED, expiresIn: HOUR_SECONDS }, SLOW_REFRESH_MS),
    );

    const responses = await Promise.all([
      readToken(accountId),
      readToken(accountId),
      readToken(accountId),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(responses.map((response) => response.body.accessToken)).toEqual(
      Array(3).fill(RENEWED.accessToken),
    );
    expect(refreshes()).toHaveLength(1);
  });

  it('refreshes a rejected access token once for forced calls that arrive together', async () => {
    const accountId = await addOauthLoginAccount(inference, db, providerId, {
      lifetimeSeconds: HOUR_SECONDS,
    });
    kimi.replyTo(
      GLOBAL_TOKEN_PATH,
      refreshedTokensReply({ ...RENEWED, expiresIn: HOUR_SECONDS }, SLOW_REFRESH_MS),
    );
    const forced = { rejectedAccessToken: ACCESS_TOKEN };

    const responses = await Promise.all([
      readToken(accountId, forced),
      readToken(accountId, forced),
      readToken(accountId, forced),
    ]);

    expect(responses.map((response) => response.body.accessToken)).toEqual(
      Array(3).fill(RENEWED.accessToken),
    );
    expect(refreshes()).toHaveLength(1);
  });

  it('answers 409 and disables the login when the auth host refuses the refresh', async () => {
    const accountId = await addOauthLoginAccount(inference, db, providerId, {
      lifetimeSeconds: SHORT_LIFETIME_SECONDS,
    });
    kimi.replyTo(GLOBAL_TOKEN_PATH, INVALID_GRANT);

    const response = await readToken(accountId).expect(409);

    expect(response.body.message).toMatch(/refused to refresh the OAuth Login/);
    expect(await listedAccount(accountId)).toMatchObject({
      isEnabled: false,
      disabledReason: expect.stringMatching(/^Sign in again/),
    });
  });

  it("answers a Codex login's account id header and prompt-cache header names", async () => {
    await offerCodexOauthLogin(db, providerId, kimi.origin);
    const token = accessToken('codex', HOUR_SECONDS);
    const accountId = await addCodexLoginAccount(inference, db, providerId, {
      accessToken: token,
      refreshToken: 'codex-refresh-token',
    });

    const response = await readToken(accountId).expect(200);

    expect(response.body).toMatchObject({
      accessToken: token,
      identityHeaders: expect.objectContaining({ 'chatgpt-account-id': ACCOUNT_ID }),
      promptCacheKeyHeaderNames: ['session-id', 'thread-id'],
    });
  });

  it('answers 404 for a Provider Account that holds an API key', async () => {
    await readToken(apiKeyAccountId).expect(404);
    await readToken(apiKeyAccountId, { rejectedAccessToken: 'any' }).expect(404);
  });

  it('answers 404 for an unknown Provider Account', async () => {
    await readToken(UNKNOWN_ACCOUNT_ID).expect(404);
  });

  it('answers 400 for a rejected access token that is not a string', async () => {
    const accountId = await addOauthLoginAccount(inference, db, providerId, {
      lifetimeSeconds: HOUR_SECONDS,
    });

    await readToken(accountId, { rejectedAccessToken: 42 }).expect(400);
  });
});
