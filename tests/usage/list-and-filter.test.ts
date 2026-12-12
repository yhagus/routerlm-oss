import type { NestNodeApplication } from '@nestjs/platform-node';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { apiKeys, attempts, models, usageLogs, users } from '@/db/schemas';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const ADA = { email: 'ada@example.com', password: "ada's password" };

type NewUsageLog = typeof usageLogs.$inferInsert;
type ModelColumns = Pick<NewUsageLog, 'modelId' | 'modelName'>;
type ApiKeyColumns = Pick<NewUsageLog, 'apiKeyId' | 'apiKeyName'>;

const SERVED_REQUEST: Omit<NewUsageLog, 'createdAt'> = {
  clientProtocol: 'openai-chat',
  isStreamed: false,
  httpStatus: 200,
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  requestBytes: 500,
  responseBytes: 800,
  cost: 0.25,
  durationMs: 900,
  attemptCount: 1,
};

describe('Usage API: listing and filtering Usage Logs (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let adaCookie: string;
  let smartId: string;
  let fastId: string;
  let ciKeyId: string;
  let laptopKeyId: string;
  let smart: ModelColumns;
  let fast: ModelColumns;
  let ci: ApiKeyColumns;
  let laptop: ApiKeyColumns;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('usage_logs, api_keys, models'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
    const ownerId = await workspaceOwnerId(app);
    [{ id: smartId }, { id: fastId }] = await db
      .insert(models)
      .values([
        { userId: ownerId, name: 'smart' },
        { userId: ownerId, name: 'fast' },
      ])
      .returning({ id: models.id });
    [{ id: ciKeyId }, { id: laptopKeyId }] = await db
      .insert(apiKeys)
      .values([
        { userId: ownerId, name: 'CI', keyId: 'ci', hash: 'hash-ci' },
        { userId: ownerId, name: 'Laptop', keyId: 'laptop', hash: 'hash-laptop' },
      ])
      .returning({ id: apiKeys.id });
    smart = { modelId: smartId, modelName: 'smart' };
    fast = { modelId: fastId, modelName: 'fast' };
    ci = { apiKeyId: ciKeyId, apiKeyName: 'CI' };
    laptop = { apiKeyId: laptopKeyId, apiKeyName: 'Laptop' };
  });

  afterAll(async () => {
    await app.close();
  });

  function getUsage(path: string) {
    return request(app.getHttpServer()).get(`/api/usage${path}`).set('Cookie', adaCookie);
  }

  it('lists Usage Logs newest first, one page at a time, with Model and API Key names', async () => {
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt: new Date('2026-11-01T10:00:00Z'), ...smart },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T11:00:00Z'),
        ...fast,
        ...ci,
      },
      { ...SERVED_REQUEST, createdAt: new Date('2026-11-01T12:00:00Z'), ...smart },
    ]);

    const firstPage = await getUsage('?pageSize=2').expect(200);
    const secondPage = await getUsage('?pageSize=2&page=2').expect(200);

    expect(firstPage.body.total).toBe(3);
    expect(firstPage.body.items.map((item: { createdAt: string }) => item.createdAt)).toEqual([
      '2026-11-01T12:00:00.000Z',
      '2026-11-01T11:00:00.000Z',
    ]);
    expect(firstPage.body.items[1]).toMatchObject({
      modelName: 'fast',
      apiKeyName: 'CI',
      cost: 0.25,
      inputTokens: 100,
    });
    expect(secondPage.body.items).toHaveLength(1);
  });

  it('leaves failed requests out of the list and its totals, keeping cancelled ones', async () => {
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt: new Date('2026-11-01T10:00:00Z'), ...smart },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T12:00:00Z'),
        ...smart,
        httpStatus: 502,
        errorCode: 'upstream_error',
        errorOrigin: 'upstream',
      },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T11:00:00Z'),
        ...smart,
        isCancelled: true,
      },
    ]);

    const list = await getUsage('').expect(200);
    const totals = await getUsage('/totals').expect(200);

    expect(list.body.items).toEqual([
      expect.objectContaining({ isCancelled: true }),
      expect.objectContaining({ httpStatus: 200, errorCode: null }),
    ]);
    expect(totals.body).toEqual(
      expect.objectContaining({ requestCount: 2, succeededCount: 1, cancelledCount: 1 }),
    );
  });

  it('shows who sent each request and from where', async () => {
    await db.insert(usageLogs).values({
      ...SERVED_REQUEST,
      createdAt: new Date('2026-11-01T10:00:00Z'),
      userAgent: 'OpenAI/Python 1.54.0',
      clientIp: '203.0.113.7',
    });

    const response = await getUsage('').expect(200);

    expect(response.body.items[0]).toMatchObject({
      userAgent: 'OpenAI/Python 1.54.0',
      clientIp: '203.0.113.7',
    });
  });

  it('shows the copied names of what served a request: its last Attempt', async () => {
    const [{ id: usageLogId }] = await db
      .insert(usageLogs)
      .values({
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T10:00:00Z'),
        ...smart,
        attemptCount: 2,
        upstreamModelId: randomUUID(),
        upstreamModelName: 'gpt-5-mini',
        providerSlug: 'main-cloud',
        providerAccountId: randomUUID(),
        providerAccountName: 'Main account',
      })
      .returning({ id: usageLogs.id });
    await db.insert(attempts).values([
      {
        usageLogId,
        startedAt: new Date('2026-11-01T10:00:00Z'),
        providerName: 'Backup Cloud',
        upstreamStatus: 503,
        failureReason: 'server_error',
        durationMs: 100,
      },
      {
        usageLogId,
        startedAt: new Date('2026-11-01T10:00:01Z'),
        providerName: 'Main Cloud',
        upstreamStatus: 200,
        durationMs: 800,
      },
    ]);

    const response = await getUsage('').expect(200);

    expect(response.body.items[0]).toMatchObject({
      upstreamModelName: 'gpt-5-mini',
      providerSlug: 'main-cloud',
      providerName: 'Main Cloud',
      providerAccountName: 'Main account',
    });
  });

  it('names no Provider for a cancelled request no Attempt served', async () => {
    const [{ id: usageLogId }] = await db
      .insert(usageLogs)
      .values({
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T10:00:00Z'),
        isCancelled: true,
      })
      .returning({ id: usageLogs.id });
    await db.insert(attempts).values({
      usageLogId,
      startedAt: new Date('2026-11-01T10:00:00Z'),
      providerName: 'Backup Cloud',
      upstreamStatus: 503,
      failureReason: 'server_error',
      durationMs: 100,
    });

    const response = await getUsage('').expect(200);

    expect(response.body.items[0]).toMatchObject({ providerName: null, providerAccountName: null });
  });

  it('returns a Usage Log’s Usage Metadata, and null for one without it', async () => {
    await db.insert(usageLogs).values([
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T10:00:00Z'),
        providerSlug: 'workbuddy',
        metadata: { type: 'workbuddy', creditCost: 0 },
      },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T09:00:00Z'),
        providerSlug: 'main-cloud',
      },
    ]);

    const response = await getUsage('').expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({
        providerSlug: 'workbuddy',
        metadata: { type: 'workbuddy', creditCost: 0 },
      }),
      expect.objectContaining({ providerSlug: 'main-cloud', metadata: null }),
    ]);
  });

  it('shows the email a Playground request copied, even after its User changes or is gone', async () => {
    const [{ id: adaId }] = await db.select({ id: users.id }).from(users);
    await db.update(users).set({ email: 'ada.renamed@example.com' }).where(eq(users.id, adaId));
    const goneUserId = randomUUID();
    const olderGoneUserId = randomUUID();
    await db.insert(usageLogs).values([
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T12:00:00Z'),
        userId: adaId,
        userEmail: ADA.email,
        isPlayground: true,
      },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T11:00:00Z'),
        userId: goneUserId,
        userEmail: 'grace@example.com',
        isPlayground: true,
      },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-01T10:00:00Z'),
        userId: olderGoneUserId,
        isPlayground: true,
      },
    ]);

    const response = await getUsage('').expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({ userId: adaId, userEmail: ADA.email }),
      expect.objectContaining({ userId: goneUserId, userEmail: 'grace@example.com' }),
      expect.objectContaining({ userId: olderGoneUserId, userEmail: null }),
    ]);
  });

  it('filters by time range, Model and API Key over the requests that count as usage', async () => {
    const inRange = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt: inRange, ...smart, ...ci },
      {
        ...SERVED_REQUEST,
        createdAt: inRange,
        ...smart,
        ...ci,
        httpStatus: 502,
        errorCode: 'upstream_error',
      },
      {
        ...SERVED_REQUEST,
        createdAt: inRange,
        ...smart,
        ...ci,
        isCancelled: true,
      },
      { ...SERVED_REQUEST, createdAt: inRange, ...fast, ...ci },
      { ...SERVED_REQUEST, createdAt: inRange, ...smart, ...laptop },
      {
        ...SERVED_REQUEST,
        createdAt: new Date('2026-11-05T10:00:00Z'),
        ...smart,
        ...ci,
      },
    ]);
    const filters =
      `from=2026-11-02T00:00:00Z&to=2026-11-03T00:00:00Z` +
      `&modelId=${smartId}&apiKeyId=${ciKeyId}`;

    const response = await getUsage(`?${filters}`).expect(200);

    expect(response.body.total).toBe(2);
    expect(
      response.body.items.map((item: { isCancelled: boolean }) => item.isCancelled).sort(),
    ).toEqual([false, true]);
  });

  it('filters by Integration and by Customer id', async () => {
    const acmeId = '11111111-1111-4111-8111-111111111111';
    const globexId = '22222222-2222-4222-8222-222222222222';
    const createdAt = new Date('2026-11-02T10:00:00Z');
    const [acmeCustomer, , globexCustomer] = await db
      .insert(usageLogs)
      .values([
        { ...SERVED_REQUEST, createdAt, ...smart, integrationId: acmeId, customerId: 'cus_1' },
        { ...SERVED_REQUEST, createdAt, ...smart, integrationId: acmeId, customerId: 'cus_2' },
        { ...SERVED_REQUEST, createdAt, ...smart, integrationId: globexId, customerId: 'cus_1' },
        { ...SERVED_REQUEST, createdAt, ...smart, ...ci },
      ])
      .returning({ id: usageLogs.id });

    const byCustomer = await getUsage('?customerId=cus_1').expect(200);
    const byBoth = await getUsage(`?integrationId=${acmeId}&customerId=cus_1`).expect(200);

    expect(byCustomer.body.items.map((item: { id: string }) => item.id).sort()).toEqual(
      [acmeCustomer.id, globexCustomer.id].sort(),
    );
    expect(byBoth.body.items).toEqual([expect.objectContaining({ id: acmeCustomer.id })]);
  });

  it('filters by Model Allowance', async () => {
    const packageA = randomUUID();
    const packageB = randomUUID();
    const createdAt = new Date('2026-11-02T10:00:00Z');
    const [inA] = await db
      .insert(usageLogs)
      .values([
        {
          ...SERVED_REQUEST,
          createdAt,
          ...smart,
          modelAllowanceId: packageA,
          modelAllowanceLabel: 'Package A',
        },
        {
          ...SERVED_REQUEST,
          createdAt,
          ...fast,
          modelAllowanceId: packageA,
          modelAllowanceLabel: 'Package A',
        },
        {
          ...SERVED_REQUEST,
          createdAt,
          ...smart,
          modelAllowanceId: packageB,
          modelAllowanceLabel: 'Package B',
        },
        { ...SERVED_REQUEST, createdAt, ...smart },
      ])
      .returning({ id: usageLogs.id });

    const response = await getUsage(`?modelAllowanceId=${packageA}`).expect(200);
    const both = await getUsage(`?modelAllowanceId=${packageA},${packageB}`).expect(200);

    expect(response.body.total).toBe(2);
    expect(response.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: inA.id, modelAllowanceLabel: 'Package A' }),
      ]),
    );
    expect(both.body.total).toBe(3);
  });

  it('filters on Playground requests', async () => {
    const [{ id: adaId }] = await db.select({ id: users.id }).from(users);
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, ...ci },
      { ...SERVED_REQUEST, createdAt, ...smart, userId: adaId, isPlayground: true },
    ]);

    const response = await getUsage('?isPlayground=true').expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({ isPlayground: true, apiKeyId: null }),
    ]);
  });

  it('filters on the served Service Tier, in the list and its totals', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, serviceTier: 'fast' },
      { ...SERVED_REQUEST, createdAt, ...smart, serviceTier: 'flex' },
      { ...SERVED_REQUEST, createdAt, ...smart },
    ]);

    const response = await getUsage('?serviceTier=fast').expect(200);
    const summary = await getUsage('/totals?serviceTier=fast,flex').expect(200);

    expect(response.body.items).toEqual([expect.objectContaining({ serviceTier: 'fast' })]);
    expect(summary.body).toEqual(expect.objectContaining({ requestCount: 2 }));
  });

  it('filters on the Served Model, in the list and its totals', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      {
        ...SERVED_REQUEST,
        createdAt,
        ...smart,
        upstreamModelName: 'auto',
        servedModelName: 'flash',
      },
      { ...SERVED_REQUEST, createdAt, ...smart, upstreamModelName: 'auto', servedModelName: 'pro' },
      { ...SERVED_REQUEST, createdAt, ...smart, upstreamModelName: 'auto' },
    ]);

    const response = await getUsage('?servedModelName=flash').expect(200);
    const summary = await getUsage('/totals?servedModelName=flash').expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({ upstreamModelName: 'auto', servedModelName: 'flash' }),
    ]);
    expect(summary.body).toEqual(expect.objectContaining({ requestCount: 1 }));
  });

  it('matches any of several Models', async () => {
    const [{ id: cheapId }] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'cheap' })
      .returning({ id: models.id });
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, httpStatus: 502 },
      { ...SERVED_REQUEST, createdAt, ...fast, isCancelled: true },
      { ...SERVED_REQUEST, createdAt, ...fast },
      { ...SERVED_REQUEST, createdAt, modelId: cheapId, modelName: 'cheap', httpStatus: 502 },
    ]);

    const response = await getUsage(`?modelId=${smartId},${fastId}`).expect(200);

    const summary = await getUsage(`/totals?modelId=${smartId},${fastId}`).expect(200);

    expect(response.body.total).toBe(2);
    expect(response.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ modelId: fastId, isCancelled: true }),
        expect.objectContaining({ modelId: fastId, isCancelled: false }),
      ]),
    );
    expect(summary.body).toEqual(
      expect.objectContaining({ requestCount: 2, succeededCount: 1, cancelledCount: 1 }),
    );
  });

  it('searches User-Agents and client IP addresses, ignoring case', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, userAgent: 'OpenAI/Python 1.54.0' },
      { ...SERVED_REQUEST, createdAt, ...smart, userAgent: 'curl/8.7.1', clientIp: '203.0.113.7' },
      { ...SERVED_REQUEST, createdAt, ...smart, clientIp: '198.51.100.20' },
    ]);

    const byUserAgent = await getUsage('?q=openai/PYTHON').expect(200);
    const byClientIp = await getUsage('?q=203.0.113').expect(200);

    expect(byUserAgent.body.items).toEqual([
      expect.objectContaining({ userAgent: 'OpenAI/Python 1.54.0' }),
    ]);
    expect(byClientIp.body.items).toEqual([expect.objectContaining({ clientIp: '203.0.113.7' })]);
  });

  it('searches Model names and API Key names, ignoring case', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, ...ci },
      { ...SERVED_REQUEST, createdAt, ...fast, ...laptop },
    ]);

    const byModel = await getUsage('?q=SMA').expect(200);
    const byApiKey = await getUsage('?q=lapTOP').expect(200);

    expect(byModel.body.items).toEqual([expect.objectContaining({ modelName: 'smart' })]);
    expect(byApiKey.body.items).toEqual([expect.objectContaining({ apiKeyName: 'Laptop' })]);
  });

  it('finds a Usage Log by its exact id', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    const [{ id }] = await db
      .insert(usageLogs)
      .values([
        { ...SERVED_REQUEST, createdAt, ...smart },
        { ...SERVED_REQUEST, createdAt, ...fast },
      ])
      .returning({ id: usageLogs.id });

    const response = await getUsage(`?q=${id}`).expect(200);

    expect(response.body.items).toEqual([expect.objectContaining({ id })]);
  });

  it('matches %, _ and \\ in the search literally', async () => {
    const ownerId = await workspaceOwnerId(app);
    const [{ id: underscoredId }, { id: percentId }, { id: backslashId }] = await db
      .insert(models)
      .values([
        { userId: ownerId, name: 'gpt_4' },
        { userId: ownerId, name: '50%off' },
        { userId: ownerId, name: 'a\\b' },
      ])
      .returning({ id: models.id });
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, modelId: underscoredId, modelName: 'gpt_4' },
      { ...SERVED_REQUEST, createdAt, modelId: percentId, modelName: '50%off' },
      { ...SERVED_REQUEST, createdAt, modelId: backslashId, modelName: 'a\\b' },
      { ...SERVED_REQUEST, createdAt, ...smart },
    ]);

    const underscore = await getUsage('?q=_').expect(200);
    const percent = await getUsage(`?q=${encodeURIComponent('%')}`).expect(200);
    const backslash = await getUsage(`?q=${encodeURIComponent('\\')}`).expect(200);

    expect(underscore.body.items).toEqual([expect.objectContaining({ modelName: 'gpt_4' })]);
    expect(percent.body.items).toEqual([expect.objectContaining({ modelName: '50%off' })]);
    expect(backslash.body.items).toEqual([expect.objectContaining({ modelName: 'a\\b' })]);
  });

  it('combines the search with the other filters, in the list and its totals', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, createdAt, ...smart, ...ci },
      { ...SERVED_REQUEST, createdAt, ...smart, ...ci, httpStatus: 502 },
      { ...SERVED_REQUEST, createdAt, ...fast, ...ci, httpStatus: 502 },
    ]);

    const response = await getUsage(`?q=smart&apiKeyId=${ciKeyId}`).expect(200);
    const summary = await getUsage(`/totals?q=smart&apiKeyId=${ciKeyId}`).expect(200);

    expect(response.body.items).toEqual([
      expect.objectContaining({ modelName: 'smart', httpStatus: 200 }),
    ]);
    expect(summary.body).toEqual(expect.objectContaining({ requestCount: 1, succeededCount: 1 }));
  });

  it('refuses a list with an element that is not a valid value', async () => {
    await getUsage(`?modelId=${smartId},not-a-uuid`).expect(400);
    await getUsage('/totals?modelAllowanceId=not-a-uuid').expect(400);
    await getUsage('?serviceTier=fast,priority').expect(400);
  });

  it('refuses a page size over the limit', async () => {
    await getUsage('?pageSize=10000').expect(400);
  });

  it('is only for signed-in Users', async () => {
    await request(app.getHttpServer()).get('/api/usage').expect(401);
  });
});
