import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { errorCaptures, usageLogs } from '@/db/schemas';
import {
  createTestApp,
  deleteAllUsers,
  setUpFirstUser,
  signInNewTenant,
  type SignedInUser,
} from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const FILTER = 'X-Workspace-Users';

describe('Maintainer User filter', () => {
  let app: NestNodeApplication;
  let cookie: string;
  let tenant: SignedInUser;
  let logId: string;
  let captureId: string;

  beforeAll(async () => {
    const setup = await createTestApp();
    app = setup.app;
    await deleteAllUpstreamData(app);
    await deleteAllUsers(app);
    cookie = await setUpFirstUser(app, {
      email: 'maintainer@example.com',
      password: 'test-password',
    });
    tenant = await signInNewTenant(app, cookie, {
      email: 'tenant@example.com',
      password: 'test-password',
    });
    const { body: me } = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    const rows = await setup.db
      .insert(usageLogs)
      .values(
        [tenant.id, me.id, null].map((userId: string | null) => ({
          userId,
          createdAt: new Date(),
          clientProtocol: 'openai-chat' as const,
          isStreamed: false,
          httpStatus: 200,
          requestBytes: 1,
          responseBytes: 1,
          durationMs: 1,
          attemptCount: 1,
        })),
      )
      .returning({ id: usageLogs.id });
    logId = rows[0].id;
    const [capture] = await setup.db
      .insert(errorCaptures)
      .values({ usageLogId: logId, requestHeaders: {}, requestBody: '{}' })
      .returning({ id: errorCaptures.id });
    captureId = capture.id;
  });

  afterAll(async () => {
    await app.close();
  });

  function read(path: string, selection: string) {
    return request(app.getHttpServer())
      .get('/api/' + path)
      .set('Cookie', cookie)
      .set(FILTER, selection);
  }

  it.each([
    'usage',
    'usage/totals',
    'usage/filter-choices',
    'error-captures',
    'affinities',
    'waiting-requests',
    'models',
    'model-groups',
  ])('rejects a Tenant selecting all on %s', async (path) => {
    await request(app.getHttpServer())
      .get('/api/' + path)
      .set('Cookie', tenant.cookie)
      .set(FILTER, 'all')
      .expect(403);
    await read(path, 'all').set('X-Workspace-User-Id', tenant.id).expect(403);
  });

  it('applies the same selection to totals and rows and keeps unidentified traffic distinct', async () => {
    for (const [selection, count] of [
      ['all', 3],
      [tenant.id, 1],
      [tenant.id + ',unknown', 2],
      ['unknown', 1],
      ['deleted', 0],
      ['none', 0],
    ] as const) {
      expect((await read('usage', selection).expect(200)).body.total).toBe(count);
      expect((await read('usage/totals', selection).expect(200)).body.requestCount).toBe(count);
    }
    await read('usage', 'invalid').expect(400);
    await request(app.getHttpServer())
      .post('/api/model-groups')
      .set('Cookie', cookie)
      .set(FILTER, 'all')
      .send({ name: 'Group', slug: 'group' })
      .expect(403);
  });

  it('distinguishes identical names across Workspaces in lists and dependent choices', async () => {
    const server = app.getHttpServer();
    for (const session of [cookie, tenant.cookie]) {
      const group = await request(server)
        .post('/api/model-groups')
        .set('Cookie', session)
        .send({ name: 'Fast', slug: 'fast' })
        .expect(201);
      await request(server)
        .post('/api/models')
        .set('Cookie', session)
        .send({ name: 'smart', groupIds: [group.body.id] })
        .expect(201);
    }
    const { body: me } = await request(server)
      .get('/api/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    for (const path of ['models', 'model-groups']) {
      expect((await read(path, 'all').expect(200)).body).toHaveLength(2);
      expect((await read(path, [me.id, tenant.id].join(',')).expect(200)).body).toHaveLength(2);
      expect((await read(path, tenant.id).expect(200)).body).toMatchObject([{ userId: tenant.id }]);
      expect(
        (
          await request(server)
            .get('/api/' + path)
            .set('Cookie', cookie)
            .expect(200)
        ).body,
      ).toMatchObject([{ userId: me.id }]);
    }
    expect((await read('usage/filter-choices', tenant.id).expect(200)).body.models).toMatchObject([
      { name: 'smart', userId: tenant.id },
    ]);
  });

  it('keeps history readable after deletion without matching a stale User selection', async () => {
    await request(app.getHttpServer())
      .delete('/api/users/' + tenant.id)
      .set('Cookie', cookie)
      .expect(204);
    for (const [path, id] of [
      ['usage', logId],
      ['error-captures', captureId],
    ]) {
      expect((await read(path, tenant.id).expect(200)).body.total).toBe(0);
      expect((await read(path, 'deleted').expect(200)).body.total).toBe(1);
      await read(path + '/' + id, 'deleted').expect(200);
      await read(path + '/' + id, 'unknown').expect(404);
    }
  });
});
