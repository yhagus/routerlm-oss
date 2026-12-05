import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import type { CatalogProvider } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { type FakeReply, FakeUpstream } from '@tests/support/fake-upstream';
import { addProviderAccount, insertApiKey, insertOpenAiChatModel } from '@tests/support/inference';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { type ChatClient, startChatClient } from '@tests/support/chat-client';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const ACCOUNT_KEY = 'ck_quotaaccount.secret';
const BACKUP_KEY = 'sk-backup-secret-9876543210';
const TEXT_REQUEST = { model: 'smart', messages: [{ role: 'user', content: 'Hi' }] };
const USAGE_PATH = '/v2/billing/meter/get-user-resource';
const HOUR_MS = 60 * 60_000;
const CST_OFFSET_MS = 8 * HOUR_MS;

const COMPLETION: FakeReply = {
  kind: 'json',
  status: 200,
  body: {
    id: 'chatcmpl-workbuddy-1',
    object: 'chat.completion',
    model: 'hy4std',
    choices: [
      { index: 0, message: { role: 'assistant', content: 'Hello.' }, finish_reason: 'stop' },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 8, credit: 1.5 },
  },
};

function usageReply(packs: Record<string, unknown>[]): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      code: 0,
      msg: 'OK',
      data: { Response: { Data: { TotalCount: packs.length, TotalDosage: 100, Accounts: packs } } },
    },
  };
}

function pack(fields: Record<string, unknown>): Record<string, unknown> {
  return { Status: 0, CapacityUnit: 'credits', ...fields };
}

function cstTimeOf(instant: Date): string {
  return new Date(instant.getTime() + CST_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19);
}

function futureDate(hours: number): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000 + hours * HOUR_MS);
}

describe('Quota Meters of a WorkBuddy Provider Account (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let workBuddy: FakeUpstream;
  let catalogWorkBuddy: CatalogProvider;
  let apiKey: string;
  let cookie: string;
  let providerId: string;
  let primaryAccountId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    workBuddy = await FakeUpstream.start();
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const shipped = catalog.find((provider) => provider.slug === 'workbuddy');
    if (!shipped) throw new Error('the Catalog has no WorkBuddy Provider');
    catalogWorkBuddy = shipped;
  });

  beforeEach(async () => {
    workBuddy.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    const inserted = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: workBuddy.baseUrl,
    });
    ({ providerId } = inserted);
    await db.delete(providerAccounts).where(eq(providerAccounts.id, inserted.providerAccountId));
    primaryAccountId = await addProviderAccount(app, db, providerId, {
      key: ACCOUNT_KEY,
      priority: 0,
    });
    await db
      .update(providers)
      .set({
        quirks: { exhaustedErrorCodes: catalogWorkBuddy.quirks.exhaustedErrorCodes },
        quotaReader: catalogWorkBuddy.quotaReader ?? null,
      })
      .where(eq(providers.id, providerId));
    await addProviderAccount(app, db, providerId, { key: BACKUP_KEY, priority: 1 });
    ({ key: apiKey } = await insertApiKey(app, db));
  });

  afterAll(async () => {
    await workBuddy.close();
    await chatClient.stop();
    await app.close();
  });

  function chat() {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${apiKey}`)
      .send(TEXT_REQUEST);
  }

  async function readQuotaNow(reply: FakeReply): Promise<request.Response> {
    workBuddy.replyTo(USAGE_PATH, reply);
    return request(app.getHttpServer())
      .post(`/api/provider-accounts/${primaryAccountId}/quota-reading`)
      .set('Cookie', cookie)
      .expect(200);
  }

  async function listedPrimaryAccount(): Promise<Record<string, unknown>> {
    const list = await request(app.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', cookie)
      .expect(200);
    return list.body.find((account: { id: string }) => account.id === primaryAccountId);
  }

  it('sums the live credit packs into one monthly meter', async () => {
    const later = futureDate(48);
    const sooner = futureDate(24);
    const reading = await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1001,
          PackageName: 'Free Plan Subscription',
          CapacitySize: 100,
          CapacityRemain: 100,
          CycleCapacitySize: 100,
          CycleCapacityRemain: 100,
          CycleCapacityUsed: null,
          CycleEndTime: cstTimeOf(later),
        }),
        pack({
          AccountId: 1002,
          PackageName: 'Plan Bonus Quota',
          CapacitySize: 1000,
          CapacityRemain: 760,
          CycleCapacitySize: 1000,
          CycleCapacityRemain: 760,
          CycleCapacityUsed: 240,
          CycleEndTime: cstTimeOf(sooner),
        }),
      ]),
    );

    expect(workBuddy.lastRequest).toMatchObject({
      method: 'POST',
      path: USAGE_PATH,
      body: { PageNumber: 1, PageSize: 100, ProductCode: 'p_tcaca', Status: [0, 3] },
      headers: {
        authorization: `Bearer ${ACCOUNT_KEY}`,
        'x-api-key': ACCOUNT_KEY,
        'content-type': 'application/json',
        'accept-language': 'en-US',
        'user-agent': 'WorkBuddy/5.11.7',
        origin: workBuddy.origin,
        referer: `${workBuddy.origin}/`,
        'x-requested-with': 'XMLHttpRequest',
        'x-codebuddy-request': '1',
        'x-domain': new URL(workBuddy.origin).host,
        'x-user-id': 'apikey-quotaaccount',
        'x-no-enterprise-id': '1',
        'x-client-version': '5.11.7',
        'x-client-platform': 'web',
        'x-client-product': 'workbuddy-ai',
      },
    });
    expect(workBuddy.lastRequest.headers['x-request-id']).toMatch(/^[0-9a-f]{32}$/);
    expect(workBuddy.lastRequest.headers['x-machine-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(workBuddy.lastRequest.headers['x-session-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(workBuddy.lastRequest.headers['x-product']).toBeUndefined();
    expect(reading.body).toMatchObject({
      quotaCheckedAt: expect.any(String),
      quotaError: null,
      usageResets: null,
    });
    expect(reading.body.quotaMeters).toHaveLength(3);
    expect(reading.body.quotaMeters[0]).toEqual({
      key: 'credits',
      label: 'Credits',
      unit: 'credits',
      used: 240,
      limit: 1100,
      remainingPercent: 78.1818,
      isUnlimited: false,
      windowSeconds: null,
      resetsAt: sooner.toISOString(),
      scope: null,
      observedAt: expect.any(String),
    });
    expect(reading.body.quotaMeters[1]).toMatchObject({
      key: 'pack:1001',
      label: 'Free Plan Subscription',
      unit: 'credits',
      used: 0,
      limit: 100,
      remainingPercent: 100,
      resetsAt: later.toISOString(),
      scope: '1001',
    });
    expect(reading.body.quotaMeters[2]).toMatchObject({
      key: 'pack:1002',
      label: 'Plan Bonus Quota',
      used: 240,
      limit: 1000,
      remainingPercent: 76,
      resetsAt: sooner.toISOString(),
      scope: '1002',
    });
  });

  it('keeps an expired pack out of the total but lists it for the toggle', async () => {
    const reset = futureDate(24);
    const expiredAt = new Date('2026-11-21T15:52:58Z');
    const reading = await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1001,
          CapacitySize: 100,
          CapacityRemain: 100,
          CycleCapacitySize: 100,
          CycleCapacityRemain: 100,
          CycleEndTime: cstTimeOf(reset),
        }),
        pack({
          Status: 3,
          AccountId: 9001,
          PackageName: 'Bonus Pack',
          CapacitySize: 250,
          CapacityRemain: 0,
          CycleCapacitySize: 250,
          CycleCapacityRemain: 0,
          DeductionEndTime: expiredAt.getTime(),
          CycleEndTime: cstTimeOf(reset),
        }),
      ]),
    );

    expect(reading.body.quotaMeters).toEqual([
      expect.objectContaining({ key: 'credits', used: 0, limit: 100, remainingPercent: 100 }),
      expect.objectContaining({
        key: 'expired:9001',
        label: 'Bonus Pack',
        used: 250,
        limit: 250,
        remainingPercent: 0,
        resetsAt: expiredAt.toISOString(),
        scope: 'expired:9001',
      }),
      expect.objectContaining({ key: 'pack:1001', used: 0, limit: 100 }),
    ]);
  });

  it('leaves the Free Plan pack out of a Pro account', async () => {
    await db
      .update(providerAccounts)
      .set({ planChoice: 'pro' })
      .where(eq(providerAccounts.id, primaryAccountId));
    const reset = futureDate(24);
    const reading = await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1,
          PackageName: 'Free Plan Subscription',
          PackageCode: 'free-1',
          CycleCapacitySize: 100,
          CycleCapacityRemain: 100,
          CycleEndTime: cstTimeOf(reset),
        }),
        pack({
          AccountId: 2,
          PackageName: 'Pro Plan Monthly Subscription',
          PackageCode: 'pro-1',
          CycleCapacitySize: 1000,
          CycleCapacityRemain: 760,
          CycleEndTime: cstTimeOf(reset),
        }),
        pack({
          AccountId: 3,
          PackageName: 'Plan Bonus Quota',
          PackageCode: 'bonus-1',
          CycleCapacitySize: 1000,
          CycleCapacityRemain: 1000,
          CycleEndTime: cstTimeOf(reset),
        }),
        pack({
          Status: 3,
          AccountId: 4,
          PackageName: 'Free Plan Subscription',
          PackageCode: 'free-expired',
          CycleCapacitySize: 100,
          CycleCapacityRemain: 0,
          DeductionEndTime: new Date('2026-11-21T15:52:58Z').getTime(),
        }),
      ]),
    );

    expect(reading.body.quotaMeters).toEqual([
      expect.objectContaining({ key: 'credits', used: 240, limit: 2000, remainingPercent: 88 }),
      expect.objectContaining({
        key: 'pack:2',
        label: 'Pro Plan Monthly Subscription',
      }),
      expect.objectContaining({ key: 'pack:3', label: 'Plan Bonus Quota' }),
    ]);
  });

  it('keeps two expired packs that share a PackageCode apart', async () => {
    const expiredAt = new Date('2026-11-21T15:52:58Z');
    const reading = await readQuotaNow(
      usageReply([
        pack({
          Status: 3,
          AccountId: 11,
          PackageName: 'Bonus Pack',
          PackageCode: 'shared-code',
          CycleCapacitySize: 50,
          CycleCapacityRemain: 0,
          DeductionEndTime: expiredAt.getTime(),
        }),
        pack({
          Status: 3,
          AccountId: 12,
          PackageName: 'Bonus Pack',
          PackageCode: 'shared-code',
          CycleCapacitySize: 100,
          CycleCapacityRemain: 0,
          DeductionEndTime: expiredAt.getTime() + 1000,
        }),
      ]),
    );

    expect(reading.body.quotaMeters.map((meter: { key: string }) => meter.key)).toEqual([
      'credits',
      'expired:11',
      'expired:12',
    ]);
  });

  it('reads the precise counts a string sends', async () => {
    const reading = await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1001,
          CapacitySize: 500,
          CapacityRemain: 380,
          CycleCapacitySizePrecise: '500',
          CycleCapacityRemainPrecise: '380',
          CycleEndTime: cstTimeOf(futureDate(24)),
        }),
      ]),
    );

    expect(reading.body.quotaMeters).toEqual([
      expect.objectContaining({ key: 'credits', used: 120, limit: 500, remainingPercent: 76 }),
      expect.objectContaining({ key: 'pack:1001', used: 120, limit: 500, remainingPercent: 76 }),
    ]);
  });

  it('keeps the last meter and records the error when WorkBuddy refuses the key', async () => {
    await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1001,
          CapacitySize: 100,
          CapacityRemain: 60,
          CycleCapacitySize: 100,
          CycleCapacityRemain: 60,
          CycleEndTime: cstTimeOf(futureDate(24)),
        }),
      ]),
    );

    const failed = await readQuotaNow({
      kind: 'json',
      status: 401,
      body: { code: 401, msg: 'unauthorized' },
    });

    expect(failed.body.quotaError).toEqual(expect.stringContaining('401'));
    expect(failed.body.quotaMeters).toEqual([
      expect.objectContaining({ key: 'credits' }),
      expect.objectContaining({ key: 'pack:1001' }),
    ]);
  });

  it('reports what WorkBuddy answered when it refuses the reading', async () => {
    const reading = await readQuotaNow({
      kind: 'json',
      status: 400,
      body: { code: 10001, msg: 'uid or enterpriseID is empty' },
    });

    expect(reading.body.quotaError).toEqual(
      expect.stringContaining('HTTP 400: {"code":10001,"msg":"uid or enterpriseID is empty"}'),
    );
    expect(reading.body.quotaMeters).toEqual([]);
  });

  it('records an error instead of a meter when the answer carries no allowance', async () => {
    const reading = await readQuotaNow({
      kind: 'json',
      status: 200,
      body: { code: 0, msg: 'OK' },
    });

    expect(reading.body.quotaError).toEqual(expect.stringContaining('without a credit allowance'));
    expect(reading.body.quotaMeters).toEqual([]);
  });

  it('skips an account whose live packs hold no credits until the cycle resets', async () => {
    const resetsAt = futureDate(2);
    await readQuotaNow(
      usageReply([
        pack({
          AccountId: 1001,
          CapacitySize: 100,
          CapacityRemain: 0,
          CycleCapacitySize: 100,
          CycleCapacityRemain: 0,
          CycleEndTime: cstTimeOf(resetsAt),
        }),
      ]),
    );
    workBuddy.reply(COMPLETION);

    await chat().expect(200);

    expect(
      workBuddy.requests
        .filter((received) => received.path !== USAGE_PATH)
        .map((received) => String(received.headers.authorization)),
    ).toEqual([`Bearer ${BACKUP_KEY}`]);
    expect(await listedPrimaryAccount()).toMatchObject({
      cooldownCause: 'exhausted',
      cooldownEndsAt: resetsAt.toISOString(),
    });
  });
});
