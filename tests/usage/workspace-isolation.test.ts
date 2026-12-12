import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { usageLogs } from '@/db/schemas';
import {
  createTestApp,
  deleteAllUsers,
  type SignedInUser,
  setUpFirstUser,
  signInNewTenant,
} from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };

type NewUsageLog = typeof usageLogs.$inferInsert;

const SERVED_REQUEST: NewUsageLog = {
  createdAt: new Date('2026-11-02T10:00:00Z'),
  clientProtocol: 'openai-chat',
  isStreamed: false,
  httpStatus: 200,
  requestBytes: 500,
  responseBytes: 800,
  cost: 0.25,
  durationMs: 900,
  attemptCount: 1,
};

describe('Usage API: workspace isolation (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let adaCookie: string;
  let adaId: string;
  let grace: SignedInUser;
  let graceLogId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('usage_logs'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
    adaId = await workspaceOwnerId(app);
    grace = await signInNewTenant(app, adaCookie, GRACE);
    await db.insert(usageLogs).values([
      { ...SERVED_REQUEST, userId: adaId, modelName: 'ada-model' },
      { ...SERVED_REQUEST, userId: adaId, modelName: 'ada-model' },
    ]);
    [{ id: graceLogId }] = await db
      .insert(usageLogs)
      .values({ ...SERVED_REQUEST, userId: grace.id, modelName: 'grace-model' })
      .returning({ id: usageLogs.id });
  });

  afterAll(async () => {
    await app.close();
  });

  function getUsage(path: string, cookie: string) {
    return request(app.getHttpServer()).get(`/api/usage${path}`).set('Cookie', cookie);
  }

  it("lists only the signed-in User's Usage Logs", async () => {
    const response = await getUsage('', grace.cookie).expect(200);

    expect(response.body.total).toBe(1);
    expect(response.body.items).toEqual([
      expect.objectContaining({ id: graceLogId, modelName: 'grace-model' }),
    ]);
  });

  it("totals only the signed-in User's Usage Logs", async () => {
    const response = await getUsage('/totals', adaCookie).expect(200);

    expect(response.body).toMatchObject({ requestCount: 2, cost: 0.5 });
  });

  it("answers 404 for another User's Usage Log", async () => {
    await getUsage(`/${graceLogId}`, adaCookie).expect(404);
  });

  it("shows a Maintainer the Usage Logs of a Tenant's workspace", async () => {
    const list = await getUsage('', adaCookie).set('X-Workspace-User-Id', grace.id).expect(200);
    await getUsage(`/${graceLogId}`, adaCookie).set('X-Workspace-User-Id', grace.id).expect(200);

    expect(list.body.items).toEqual([
      expect.objectContaining({ id: graceLogId, modelName: 'grace-model' }),
    ]);
  });
});
