import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { apiKeys, models, usageLogs, users } from '@/db/schemas';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';
import { insertUsageLogsOwnedBy } from '@tests/support/usage-logs';

const ADA = { email: 'ada@example.com', password: "ada's password" };

type NewUsageLog = typeof usageLogs.$inferInsert;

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

describe('Usage API: summary totals (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let adaCookie: string;
  let ownerId: string;
  let smartId: string;
  let ciKeyId: string;
  let laptopKeyId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('usage_logs, api_keys, models'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
    ownerId = await workspaceOwnerId(app);
    [{ id: smartId }] = await db
      .insert(models)
      .values({ userId: ownerId, name: 'smart' })
      .returning({ id: models.id });
    [{ id: ciKeyId }, { id: laptopKeyId }] = await db
      .insert(apiKeys)
      .values([
        { userId: ownerId, name: 'CI', keyId: 'ci', hash: 'hash-ci' },
        { userId: ownerId, name: 'Laptop', keyId: 'laptop', hash: 'hash-laptop' },
      ])
      .returning({ id: apiKeys.id });
  });

  afterAll(async () => {
    await app.close();
  });

  function getUsage(path: string) {
    return request(app.getHttpServer()).get(`/api/usage${path}`).set('Cookie', adaCookie);
  }

  it('summarizes statuses, tokens, Cost and latency percentiles over the filtered logs', async () => {
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await insertUsageLogsOwnedBy(db, ownerId, [
      {
        ...SERVED_REQUEST,
        createdAt,
        durationMs: 100,
        timeToFirstTokenMs: 50,
        cacheReadTokens: 30,
        cacheWriteTokens: 5,
      },
      { ...SERVED_REQUEST, createdAt, durationMs: 200, timeToFirstTokenMs: 150, cost: null },
      {
        ...SERVED_REQUEST,
        createdAt,
        durationMs: 300,
        httpStatus: 502,
        errorCode: 'upstream_error',
        inputTokens: null,
        outputTokens: null,
      },
      { ...SERVED_REQUEST, createdAt, durationMs: 400, isCancelled: true },
      { ...SERVED_REQUEST, createdAt, durationMs: 500 },
      { ...SERVED_REQUEST, createdAt: new Date('2026-10-01T10:00:00Z'), durationMs: 9000 },
    ]);

    const response = await getUsage('/totals?from=2026-11-01T00:00:00Z').expect(200);

    expect(response.body).toEqual({
      requestCount: 4,
      succeededCount: 3,
      cancelledCount: 1,
      inputTokens: 400,
      outputTokens: 40,
      cacheReadTokens: 30,
      cacheWriteTokens: 5,
      cost: 0.75,
      durationMsP50: 300,
      durationMsP95: 485,
      timeToFirstTokenMsP50: 100,
      timeToFirstTokenMsP95: 145,
      outputSpeedP50: null,
      outputSpeedP5: null,
    });
  });

  it('summarizes no logs as zeros with no percentiles', async () => {
    const response = await getUsage('/totals').expect(200);

    expect(response.body).toEqual({
      requestCount: 0,
      succeededCount: 0,
      cancelledCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      cost: 0,
      durationMsP50: null,
      durationMsP95: null,
      timeToFirstTokenMsP50: null,
      timeToFirstTokenMsP95: null,
      outputSpeedP50: null,
      outputSpeedP5: null,
    });
  });

  it('matches the listed API Keys or the Playground when both are asked for', async () => {
    const [{ id: adaId }] = await db.select({ id: users.id }).from(users);
    const [{ id: scriptKeyId }] = await db
      .insert(apiKeys)
      .values({
        userId: await workspaceOwnerId(app),
        name: 'Script',
        keyId: 'script',
        hash: 'hash-script',
      })
      .returning({ id: apiKeys.id });
    const createdAt = new Date('2026-11-02T10:00:00Z');
    await insertUsageLogsOwnedBy(db, ownerId, [
      { ...SERVED_REQUEST, createdAt, modelId: smartId, apiKeyId: ciKeyId },
      { ...SERVED_REQUEST, createdAt, modelId: smartId, apiKeyId: laptopKeyId },
      { ...SERVED_REQUEST, createdAt, modelId: smartId, apiKeyId: scriptKeyId },
      { ...SERVED_REQUEST, createdAt, modelId: smartId, userId: adaId, isPlayground: true },
    ]);

    const response = await getUsage(
      `/totals?apiKeyId=${ciKeyId},${laptopKeyId}&isPlayground=true`,
    ).expect(200);

    expect(response.body.requestCount).toBe(3);
  });
});
