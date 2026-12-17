import { generateKeyPairSync } from 'node:crypto';
import { JwtSigner } from '@nestjs/authentication';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts } from '@/db/schemas';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { CLIENT_ID, ISSUER_PATH, TOKEN_PATH } from '@tests/support/openai-codex-oauth';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const SIGN_INS = '/api/provider-accounts/sign-ins';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';

describe('Registering RouterLM with ChatGPT', () => {
  let app: NestNodeApplication;
  let db: Database;
  let upstream: FakeUpstream;
  let cookie: string;
  let providerId: string;
  let issuer: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    upstream = await FakeUpstream.start();
    issuer = upstream.origin + ISSUER_PATH;
  });
  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, { email: 'ops@example.com', password: 'ops password' });
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send({
        slug: 'openai-codex',
        name: 'OpenAI Codex',
        endpoints: [{ kind: 'chat', protocol: 'openai-responses', baseUrl: upstream.baseUrl }],
        authStyle: 'bearer',
        credentialKinds: ['oauth-login'],
        oauthLogin: { flow: 'openai-codex', issuer },
      })
      .expect(201);
    providerId = provider.body.id;
  });
  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  async function start(providerAccountId?: string) {
    const reply = await request(app.getHttpServer())
      .post(SIGN_INS)
      .set('Cookie', cookie)
      .send({ providerId, providerAccountId })
      .expect(201);
    expect(reply.body.flow).toBe('callback');
    const url = new URL(reply.body.verificationUri);
    expect(url.pathname).toBe(ISSUER_PATH + '/api/accounts/authorize');
    return { params: url.searchParams, id: String(reply.body.id) };
  }
  function finish({ params, id }: Awaited<ReturnType<typeof start>>, clientId = CLIENT_ID) {
    const callback = new URL(String(params.get('redirect_uri')));
    callback.searchParams.set('state', String(params.get('state')));
    callback.searchParams.set('code', 'approved');
    if (clientId) callback.searchParams.set('client_id', clientId);
    return request(app.getHttpServer())
      .post(SIGN_INS + '/' + id + '/callback')
      .set('Cookie', cookie)
      .send({ callbackUrl: callback.href });
  }
  function grant(nonce: string, grantedScope = scope, subject = 'user', signingKey = privateKey) {
    const signer = new JwtSigner({
      key: signingKey,
      alg: 'RS256',
      kid: 'test',
      issuer,
      audience: CLIENT_ID,
    });
    const token = signer.sign({ sub: subject, nonce, email: 'ada@example.com' });
    upstream.replyTo(TOKEN_PATH, {
      kind: 'json',
      status: 200,
      body: {
        scope: grantedScope,
        id_token: token,
        access_token: 'access',
        refresh_token: 'refresh',
        expires_in: 3600,
      },
    });
    upstream.replyTo(ISSUER_PATH + '/.well-known/jwks.json', {
      kind: 'json',
      status: 200,
      body: { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' }] },
    });
  }
  it('exchanges a PKCE grant and reuses the registered client and host on reauthorization', async () => {
    const attempt = await start();
    expect(Object.fromEntries(attempt.params)).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'RouterLM',
      resource: 'https://api.openai.com/v1',
      scope,
      ext_agent_host_id: expect.stringMatching(/^urn:uuid:/),
      code_challenge_method: 'S256',
      code_challenge: expect.stringMatching(/^[\w-]{43}$/),
    });
    grant(String(attempt.params.get('nonce')));
    const result = await finish(attempt).expect(201);
    expect(result.body.status).toBe('completed');
    expect(upstream.requests[0].body).toMatchObject({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code: 'approved',
      resource: 'https://api.openai.com/v1',
      redirect_uri: attempt.params.get('redirect_uri'),
      code_verifier: expect.any(String),
    });
    const again = await start(result.body.providerAccount.id);
    expect(again.params.get('client_id')).toBe(CLIENT_ID);
    expect(again.params.has('agent_name_hint')).toBe(false);
    expect(again.params.get('ext_agent_host_id')).toBe(attempt.params.get('ext_agent_host_id'));
    expect(again.params.get('state')).not.toBe(attempt.params.get('state'));
    grant(String(again.params.get('nonce')), scope, 'other-user');
    expect((await finish(again, '')).body.status).toBe('denied');
  });
  it('completes through the local browser listener', async () => {
    const attempt = await start();
    grant(String(attempt.params.get('nonce')));
    const callback = new URL(String(attempt.params.get('redirect_uri')));
    expect(callback.hostname).toBe('127.0.0.1');
    expect(callback.pathname).toBe('/auth/callback');
    callback.search = new URLSearchParams({
      state: String(attempt.params.get('state')),
      code: 'approved',
      client_id: CLIENT_ID,
    }).toString();
    const result = await fetch(callback);
    expect(result.status).toBe(200);
    const status = await request(app.getHttpServer())
      .get(SIGN_INS + '/' + attempt.id)
      .set('Cookie', cookie)
      .expect(200);
    expect(status.body.status).toBe('completed');
  });
  it('rejects an ID token with an untrusted signature', async () => {
    const attempt = await start();
    const { privateKey: otherKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    grant(String(attempt.params.get('nonce')), scope, 'user', otherKey);
    const response = await finish(attempt).expect(201);
    expect(response.body.status).toBe('denied');
  });
  it.each(['scope', 'nonce', 'registration', 'state'])('rejects invalid %s', async (problem) => {
    const attempt = await start();
    if (problem === 'state') attempt.params.set('state', 'wrong');
    grant(
      problem === 'nonce' ? 'wrong' : String(attempt.params.get('nonce')),
      problem === 'scope' ? 'openid' : scope,
    );
    const response = await finish(attempt, problem === 'registration' ? '' : CLIENT_ID);
    if (problem === 'state') expect(response.status).toBe(400);
    else expect(response.body.status).toBe('denied');
    expect(
      await db.select().from(providerAccounts).where(eq(providerAccounts.providerId, providerId)),
    ).toHaveLength(0);
  });
});
