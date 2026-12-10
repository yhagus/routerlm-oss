import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts } from '@/db/schemas';
import { CONSTELLATIONS } from '@/upstream/models/constellation-name';
import { NO_REFRESH_TOKEN } from '@/upstream/providers/freepi-login-client';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import { FakeUpstream, type ReceivedRequest } from '@tests/support/fake-upstream';
import {
  ACCESS_TOKEN,
  CONFIRM_CODE,
  CONNECT_POLL_PATH,
  CONNECT_START_PATH,
  CONNECT_URL,
  CONSENT_VERSION,
  NINETY_DAYS_SECONDS,
  POLL_SECRET,
  connectStartReply,
  deniedReply,
  expiredReply,
  grantedReply,
  ME_PATH,
  meReply,
  pendingReply,
  SESSION_ID,
} from '@tests/support/freepi-oauth';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { OAUTH_SIGN_INS_QUEUE } = await import('@/queue/models/queue-names');

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const POLL_INTERVAL_SECONDS = 0.1;
const LONG_ENOUGH_SECONDS = 60;
const WAIT_TIMEOUT_MS = 5_000;
const WAIT_STEP_MS = 25;

type SignIn = {
  id: string;
  status: 'pending' | 'completed' | 'denied' | 'expired';
  providerAccount?: { id: string; name: string };
};

describe('Signing in to FreePi for an OAuth Login (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: TestingModule;
  let pollQueue: Queue;
  let authHost: FakeUpstream;
  let cookie: string;
  let providerId: string;
  let testNumber = 0;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    pollQueue = app.get<Queue>(getQueueToken(OAUTH_SIGN_INS_QUEUE));
    await pollQueue.obliterate({ force: true });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    authHost = await FakeUpstream.start();
  });

  beforeEach(async () => {
    authHost.reset();
    await deleteAllUpstreamData(app, worker);
    cookie = await setUpFirstUser(app, OPERATOR);
    testNumber += 1;
    providerId = await createProvider();
  });

  afterAll(async () => {
    await worker.close();
    await pollQueue.obliterate({ force: true });
    await app.close();
    await authHost.close();
  });

  const authBase = () => `${authHost.origin}/freepi-${testNumber}`;

  async function createProvider(): Promise<string> {
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send({
        slug: `freepi-${testNumber}`,
        name: 'FreePi',
        termsRisk: true,
        endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: `${authBase()}/v1` }],
        authStyle: 'bearer',
        credentialKinds: ['oauth-login'],
        oauthLogin: {
          flow: 'freepi',
          authHost: authBase(),
          consentVersion: CONSENT_VERSION,
        },
      })
      .expect(201);
    return provider.body.id;
  }

  const startPath = () => `/freepi-${testNumber}${CONNECT_START_PATH}`;
  const pollPath = () => `/freepi-${testNumber}${CONNECT_POLL_PATH}`;
  const mePath = () => `/freepi-${testNumber}${ME_PATH}`;

  function authHostAnswers(
    timing: { expiresIn: number; interval?: number },
    ...polls: ReturnType<typeof pendingReply>[]
  ): void {
    authHost.replyTo(startPath(), connectStartReply(timing));
    for (const poll of polls) {
      authHost.replyTo(pollPath(), poll);
    }
  }

  function startSignIn(body: object = { providerId }) {
    return request(app.getHttpServer())
      .post('/api/provider-accounts/sign-ins')
      .set('Cookie', cookie)
      .send(body);
  }

  async function readSignIn(signInId: string): Promise<SignIn> {
    const response = await request(app.getHttpServer())
      .get(`/api/provider-accounts/sign-ins/${signInId}`)
      .set('Cookie', cookie)
      .expect(200);
    return response.body;
  }

  async function until<Value>(read: () => Promise<Value | undefined>, what: string) {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const value = await read();
      if (value !== undefined) return value;
      await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
    }
    throw new Error(`Timed out waiting for ${what}`);
  }

  function endedSignIn(signInId: string): Promise<SignIn> {
    return until(async () => {
      const signIn = await readSignIn(signInId);
      return signIn.status === 'pending' ? undefined : signIn;
    }, 'the sign-in to end');
  }

  function pollsReceived(): ReceivedRequest[] {
    return authHost.requests.filter((received) => received.path === pollPath());
  }

  function untilPolled(count: number): Promise<ReceivedRequest[]> {
    return until(
      async () => (pollsReceived().length >= count ? pollsReceived() : undefined),
      `${count} polls`,
    );
  }

  async function completedSignIn(): Promise<SignIn> {
    authHostAnswers(
      { expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS },
      grantedReply(),
    );
    const started = await startSignIn().expect(201);
    return endedSignIn(started.body.id);
  }

  it('starts a sign-in with the confirmation code and the connect link, recording the consent version', async () => {
    authHostAnswers({ expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS });
    const startedAt = Date.now();

    const started = await startSignIn().expect(201);

    expect(started.body).toEqual({
      id: expect.any(String),
      status: 'pending',
      flow: 'device-code',
      userCode: CONFIRM_CODE,
      verificationUri: CONNECT_URL,
      verificationUriComplete: null,
      expiresAt: expect.any(String),
    });
    const expiresInMs = new Date(started.body.expiresAt).getTime() - startedAt;
    expect(expiresInMs).toBeGreaterThan((LONG_ENOUGH_SECONDS - 1) * 1000);
    expect(expiresInMs).toBeLessThan((LONG_ENOUGH_SECONDS + 5) * 1000);
    const [authorization] = authHost.requests;
    expect(authorization.method).toBe('POST');
    expect(authorization.body).toEqual({ consent_version: CONSENT_VERSION });
    expect(started.text).not.toContain(POLL_SECRET);
  });

  it('stays pending while the connect page waits for approval, polling with both secrets', async () => {
    authHostAnswers(
      { expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS },
      pendingReply(),
      pendingReply(),
      pendingReply(),
    );

    const started = await startSignIn().expect(201);
    const polls = await untilPolled(3);

    expect(polls[0].body).toEqual({ session_id: SESSION_ID, poll_secret: POLL_SECRET });
    expect(await readSignIn(started.body.id)).toMatchObject({
      status: 'pending',
      userCode: CONFIRM_CODE,
    });
  });

  it('creates a Provider Account holding the 90-day login, named after the FreePi handle', async () => {
    authHost.replyTo(mePath(), meReply({ handle: 'edu-af13ad' }));
    const grantedAfter = Date.now();

    const signIn = await completedSignIn();
    const list = await request(app.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', cookie)
      .expect(200);

    expect(signIn).toEqual({
      id: expect.any(String),
      status: 'completed',
      providerAccount: expect.objectContaining({
        providerId,
        name: 'edu-af13ad',
        credentialKind: 'oauth-login',
        oauthRegion: null,
        keyLastFour: null,
        isEnabled: true,
      }),
    });
    const [stored] = await db
      .select()
      .from(providerAccounts)
      .where(eq(providerAccounts.id, signIn.providerAccount?.id ?? ''));
    const keyCipher = app.get(ProviderKeyCipher);
    expect(stored.encryptedKey).toBeNull();
    expect(stored.oauthEncryptedAccessToken).not.toContain(ACCESS_TOKEN);
    expect(keyCipher.decrypt(stored.oauthEncryptedAccessToken ?? '')).toBe(ACCESS_TOKEN);
    expect(keyCipher.decrypt(stored.oauthEncryptedRefreshToken ?? '')).toBe(NO_REFRESH_TOKEN);
    const lifetimeMs = (stored.oauthExpiresAt?.getTime() ?? 0) - grantedAfter;
    expect(lifetimeMs).toBeGreaterThan((NINETY_DAYS_SECONDS - 5) * 1000);
    expect(lifetimeMs).toBeLessThan((NINETY_DAYS_SECONDS + 5) * 1000);
    const responseText = JSON.stringify(signIn) + list.text;
    expect(responseText).not.toContain(ACCESS_TOKEN);
    expect(responseText).not.toContain(POLL_SECRET);
  });

  it('reads the handle from /me with the access token and no CLI identity', async () => {
    authHost.replyTo(mePath(), meReply({ handle: 'edu-af13ad' }));

    await completedSignIn();

    const meRequest = authHost.requests.find((received) => received.path === mePath());
    expect(meRequest?.method).toBe('GET');
    expect(meRequest?.headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    const identityHeaders = Object.keys(meRequest?.headers ?? {}).filter(
      (name) => name.startsWith('x-client') || name.startsWith('x-session'),
    );
    expect(identityHeaders).toEqual([]);
  });

  it('gives the Provider Account a generated name when /me cannot be read', async () => {
    authHost.replyTo(mePath(), { kind: 'json', status: 500, body: {} });

    const signIn = await completedSignIn();

    const [first, second] = (signIn.providerAccount?.name ?? '').split(' ');
    expect(CONSTELLATIONS).toContain(first);
    expect(CONSTELLATIONS).toContain(second);
  });

  it('reports a sign-in the user denied, and creates no Provider Account', async () => {
    authHostAnswers(
      { expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS },
      deniedReply(),
    );

    const started = await startSignIn().expect(201);
    const signIn = await endedSignIn(started.body.id);

    expect(signIn).toEqual({ id: started.body.id, status: 'denied' });
    expect(await db.select().from(providerAccounts)).toEqual([]);
  });

  it('reports a sign-in whose connect session expired', async () => {
    authHostAnswers(
      { expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS },
      expiredReply(),
    );

    const started = await startSignIn().expect(201);
    const signIn = await endedSignIn(started.body.id);

    expect(signIn).toEqual({ id: started.body.id, status: 'expired' });
  });

  it('signs in again on an existing Provider Account, replacing its login and keeping the rest', async () => {
    authHost.replyTo(mePath(), meReply({ handle: 'edu-af13ad' }));
    const first = await completedSignIn();
    const accountId = first.providerAccount?.id ?? '';
    await request(app.getHttpServer())
      .patch(`/api/provider-accounts/${accountId}`)
      .set('Cookie', cookie)
      .send({ name: 'Team plan', priority: 7 })
      .expect(200);
    const secondToken = grantedReply({ lifetimeSeconds: 900 });

    authHostAnswers(
      { expiresIn: LONG_ENOUGH_SECONDS, interval: POLL_INTERVAL_SECONDS },
      secondToken,
    );
    const started = await startSignIn({ providerId, providerAccountId: accountId }).expect(201);
    const signIn = await endedSignIn(started.body.id);

    expect(signIn).toEqual({
      id: started.body.id,
      status: 'completed',
      providerAccount: expect.objectContaining({
        id: accountId,
        name: 'Team plan',
        priority: 7,
        isEnabled: true,
      }),
    });
    const stored = await db.select().from(providerAccounts);
    expect(stored).toHaveLength(1);
    const lifetimeMs =
      (stored[0].oauthExpiresAt?.getTime() ?? 0) - (stored[0].oauthGrantedAt?.getTime() ?? 0);
    expect(lifetimeMs).toBeGreaterThan(895 * 1000);
    expect(lifetimeMs).toBeLessThan(905 * 1000);
  });

  it('refuses a sign-in to a Provider that offers no OAuth Login', async () => {
    const apiKeyOnlyProviderId = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send({
        slug: 'acme',
        name: 'Acme',
        endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: `${authBase()}/v1` }],
        authStyle: 'bearer',
      })
      .expect(201)
      .then((response) => response.body.id);

    const refused = await startSignIn({ providerId: apiKeyOnlyProviderId });

    expect(refused.status).toBe(409);
    expect(authHost.requests).toEqual([]);
  });

  it('answers 502 when the auth host starts no sign-in', async () => {
    authHost.replyTo(startPath(), {
      kind: 'json',
      status: 503,
      body: { code: 'unavailable', message: 'temporarily unavailable' },
    });

    await startSignIn().expect(502);
  });
});
