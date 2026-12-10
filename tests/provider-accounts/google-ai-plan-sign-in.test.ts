import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { providers } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { insertOpenAiChatModel } from '@tests/support/inference';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const SIGN_INS_PATH = '/api/provider-accounts/sign-ins';
const CLIENT_ID = 'client-id.apps.googleusercontent.com';
const CLIENT_SECRET = 'client-secret';

describe('Starting a Google AI Plan sign-in (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let upstream: FakeUpstream;
  let cookie: string;
  let providerId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    ({ providerId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    }));
  });

  afterAll(async () => {
    await upstream.close();
    await app.close();
  });

  async function offerGoogleSignIn(clientId: string, clientSecret: string): Promise<void> {
    await db
      .update(providers)
      .set({ oauthLogin: { flow: 'google-ai-plan', clientId, clientSecret } })
      .where(eq(providers.id, providerId));
  }

  it('refuses to start before the operator fills in the approved OAuth client', async () => {
    await offerGoogleSignIn('', '');

    const response = await request(app.getHttpServer())
      .post(SIGN_INS_PATH)
      .set('Cookie', cookie)
      .send({ providerId })
      .expect(409);

    expect(response.body.message).toContain('OAuth client id and secret');
  });

  it('hands back the Google authorization URL instead of a device code', async () => {
    await offerGoogleSignIn(CLIENT_ID, CLIENT_SECRET);

    const signIn = await request(app.getHttpServer())
      .post(SIGN_INS_PATH)
      .set('Cookie', cookie)
      .send({ providerId })
      .expect(201);

    expect(signIn.body).toMatchObject({ status: 'pending', flow: 'callback' });
    expect(signIn.body).not.toHaveProperty('userCode');

    const url = new URL(signIn.body.verificationUri);
    const params = url.searchParams;
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(params.get('client_id')).toBe(CLIENT_ID);
    expect(params.get('response_type')).toBe('code');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.get('redirect_uri')).toBe('http://127.0.0.1:1456/oauth2callback');
    expect(params.get('scope')).toContain(
      'https://www.googleapis.com/auth/generative-language.peruserquota',
    );

    const read = await request(app.getHttpServer())
      .get(`${SIGN_INS_PATH}/${signIn.body.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(read.body).toEqual(signIn.body);
  });
});
