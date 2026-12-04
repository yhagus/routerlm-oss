import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import type { CatalogProvider } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { type FakeReply, FakeUpstream } from '@tests/support/fake-upstream';
import { ACCESS_TOKEN, addFreePiLoginAccount, ME_PATH, meReply } from '@tests/support/freepi-oauth';
import { insertOpenAiChatModel } from '@tests/support/inference';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const HOUR_MS = 60 * 60_000;

describe('Quota Meters of a FreePi Provider Account (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let freepi: FakeUpstream;
  let catalogFreePi: CatalogProvider;
  let cookie: string;
  let providerId: string;
  let accountId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    freepi = await FakeUpstream.start();
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const freePi = catalog.find((provider) => provider.slug === 'freepi');
    if (!freePi) throw new Error('the Catalog has no FreePi Provider');
    catalogFreePi = freePi;
  });

  beforeEach(async () => {
    freepi.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    const inserted = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: freepi.baseUrl,
    });
    providerId = inserted.providerId;
    await db
      .update(providers)
      .set({
        quirks: catalogFreePi.quirks,
        quotaReader: catalogFreePi.quotaReader ?? null,
        oauthLogin: catalogFreePi.oauthLogin ?? null,
      })
      .where(eq(providers.id, providerId));
    accountId = await addFreePiLoginAccount(app, db, providerId);
  });

  afterAll(async () => {
    await freepi.close();
    await app.close();
  });

  async function readQuotaNow(reply: FakeReply): Promise<request.Response> {
    freepi.replyTo(ME_PATH, reply);
    return request(app.getHttpServer())
      .post(`/api/provider-accounts/${accountId}/quota-reading`)
      .set('Cookie', cookie)
      .expect(200);
  }

  async function listedAccount(): Promise<Record<string, unknown>> {
    const list = await request(app.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', cookie)
      .expect(200);
    return list.body.find((account: { id: string }) => account.id === accountId);
  }

  it('stores the daily-credit meter FreePi reports', async () => {
    const refillAt = new Date(Date.now() + 6 * HOUR_MS);

    const reading = await readQuotaNow(
      meReply({
        handle: 'edu-af13ad',
        allowanceCredits: 4000,
        remainingCreditsToday: 1000,
        refillAt: refillAt.toISOString(),
      }),
    );

    expect(freepi.lastRequest).toMatchObject({
      method: 'GET',
      path: ME_PATH,
      headers: { authorization: `Bearer ${ACCESS_TOKEN}`, accept: 'application/json' },
    });
    expect(reading.body).toEqual({
      quotaCheckedAt: expect.any(String),
      quotaError: null,
      quotaMeters: [
        {
          key: 'daily-credits',
          label: 'Daily credits',
          unit: 'credits',
          used: 3000,
          limit: 4000,
          remainingPercent: 25,
          isUnlimited: false,
          windowSeconds: null,
          resetsAt: refillAt.toISOString(),
          scope: null,
          observedAt: expect.any(String),
        },
      ],
      usageResets: null,
    });
  });

  it('skips the account until the allowance refills once its daily credits are used up', async () => {
    const refillAt = new Date(Date.now() + 6 * HOUR_MS);

    await readQuotaNow(meReply({ remainingCreditsToday: 0, refillAt: refillAt.toISOString() }));

    expect(await listedAccount()).toMatchObject({
      cooldownCause: 'exhausted',
      cooldownEndsAt: refillAt.toISOString(),
    });
  });

  it('reads a login past its half-life without spending a refresh FreePi does not offer', async () => {
    accountId = await addFreePiLoginAccount(app, db, providerId, {
      ageSeconds: 46 * 24 * 60 * 60,
      deviceId: 'aged-device-0123456789abcdef',
    });

    const reading = await readQuotaNow(meReply({}));

    expect(reading.body.quotaError).toBeNull();
    expect(reading.body.quotaMeters).toHaveLength(1);
    expect(await listedAccount()).toMatchObject({ isEnabled: true, disabledReason: null });
  });

  it('records an error when the consent version has moved on, asking for the sign-in again', async () => {
    await db
      .update(providers)
      .set({
        oauthLogin: { flow: 'freepi', authHost: freepi.baseUrl, consentVersion: '5' },
      })
      .where(eq(providers.id, providerId));

    const reading = await readQuotaNow(meReply({ consentVersion: '4' }));

    expect(reading.body.quotaError).toEqual(
      expect.stringContaining('FreePi records consent version 4'),
    );
    expect(reading.body.quotaError).toEqual(
      expect.stringContaining('sign the Provider Account in again'),
    );
  });

  it('keeps the last meters and records the error when FreePi refuses the credential', async () => {
    await readQuotaNow(meReply({}));

    const failed = await readQuotaNow({
      kind: 'json',
      status: 401,
      body: { code: 'unauthorized', message: 'Invalid token' },
    });

    expect(failed.body.quotaError).toEqual(expect.stringContaining('401'));
    expect(failed.body.quotaMeters).toHaveLength(1);
  });
});
