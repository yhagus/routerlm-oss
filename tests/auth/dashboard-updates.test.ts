import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { userPreferences } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { GATEWAY_VERSION } from '@/libs/models/gateway-version';
import {
  createTestApp,
  deleteAllUsers,
  setUpFirstUser,
  signInNewTenant,
  sessionCookieFor,
} from '@tests/support/test-app';

describe('Dashboard release notes', () => {
  let app: NestNodeApplication;
  let db: Database;
  let cookie: string;
  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    await deleteAllUsers(app);
    cookie = await setUpFirstUser(app, { email: 'owner@example.com', password: 'owner password' });
  });
  afterAll(async () => {
    await app.close();
  });
  const path = '/api/profile/last-seen-version';
  const version = GATEWAY_VERSION;
  async function seenBy(session: string) {
    const result = await request(app.getHttpServer())
      .get('/api/profile')
      .set('Cookie', session)
      .expect(200);
    return result.body.lastSeenVersion;
  }
  it('starts new users caught up and records views across sessions for the signed-in user only', async () => {
    const tenant = await signInNewTenant(app, cookie, {
      email: 'reader@example.com',
      password: 'tenant password',
    });
    expect(await seenBy(tenant.cookie)).toBe(version);
    await db.update(userPreferences).set({ lastSeenVersion: null });
    expect(await seenBy(cookie)).toBeNull();
    const server = app.getHttpServer();
    await request(server)
      .put(path)
      .set('Cookie', cookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ version })
      .expect(200, { lastSeenVersion: version });
    expect(await seenBy(cookie)).toBe(version);
    expect(await seenBy(tenant.cookie)).toBeNull();
    await request(server).put(path).set('Cookie', tenant.cookie).send({ version }).expect(200);
    expect(await seenBy(await sessionCookieFor(app, tenant.id))).toBe(version);
  });
  it('rejects unrecognized versions and preserves a newer read marker after rollback', async () => {
    const server = app.getHttpServer();
    const newer = '99999.0.0';
    await request(server).put(path).send({ version }).expect(401);
    await request(server).put(path).set('Cookie', cookie).send({ version: newer }).expect(400);
    await db.update(userPreferences).set({ lastSeenVersion: newer });
    await request(server)
      .put(path)
      .set('Cookie', cookie)
      .send({ version })
      .expect(200, { lastSeenVersion: newer });
    expect(await seenBy(cookie)).toBe(newer);
  });
});
