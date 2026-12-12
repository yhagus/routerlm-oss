import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  deleteAllUsers,
  setUpFirstUser,
  type SignedInUser,
  signInNewTenant,
} from '@tests/support/test-app';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };
const WORKSPACE_USER_ID = 'X-Workspace-User-Id';
const ANY_ID = '00000000-0000-4000-8000-000000000000';
const UNKNOWN_USER_ID = '00000000-0000-4000-8000-00000000dead';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

const WORKSPACE_ENDPOINTS: [Method, string][] = [
  ['get', '/api/overview'],
  ['get', '/api/usage'],
  ['get', '/api/waiting-requests'],
  ['get', '/api/affinities'],
  ['get', '/api/error-captures'],
  ['post', `/api/playground/upstream-models/${ANY_ID}/probe`],
  ['get', '/api/models'],
  ['delete', `/api/models/${ANY_ID}/routes/${ANY_ID}`],
  ['get', '/api/model-groups'],
  ['get', '/api/providers'],
  ['get', '/api/provider-accounts'],
  ['post', `/api/provider-accounts/${ANY_ID}/plan`],
  ['post', `/api/provider-accounts/${ANY_ID}/quota-reading`],
  ['get', `/api/provider-accounts/sign-ins/${ANY_ID}`],
  ['get', '/api/upstream-models'],
  ['get', `/api/upstream-models/${ANY_ID}/pricing-windows`],
  ['get', '/api/api-keys'],
  ['get', '/api/integrations'],
];

const NON_WORKSPACE_ENDPOINTS: [Method, string][] = [
  ['get', '/api/auth/me'],
  ['get', '/api/time-zone'],
];

describe('Workspace scope of a dashboard request (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let tenant: SignedInUser;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUsers(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    tenant = await signInNewTenant(app, maintainerCookie, GRACE);
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(WORKSPACE_ENDPOINTS)(
    'refuses a Tenant naming a workspace on %s %s, even their own',
    async (method, path) => {
      await request(app.getHttpServer())
        [method](path)
        .set('Cookie', tenant.cookie)
        .set(WORKSPACE_USER_ID, tenant.id)
        .send({})
        .expect(403);
    },
  );

  it.each(NON_WORKSPACE_ENDPOINTS)(
    'refuses a Tenant naming a workspace on %s %s, which has none',
    async (method, path) => {
      await request(app.getHttpServer())
        [method](path)
        .set('Cookie', tenant.cookie)
        .set(WORKSPACE_USER_ID, tenant.id)
        .expect(403);
    },
  );

  it('answers 404 when a Maintainer names an unknown User', async () => {
    const server = app.getHttpServer();

    await request(server)
      .get('/api/models')
      .set('Cookie', maintainerCookie)
      .set(WORKSPACE_USER_ID, UNKNOWN_USER_ID)
      .expect(404);
    await request(server)
      .get('/api/models')
      .set('Cookie', maintainerCookie)
      .set(WORKSPACE_USER_ID, 'not-a-user-id')
      .expect(404);
  });

  it("lets a Maintainer read a Tenant's workspace without changing the session", async () => {
    const server = app.getHttpServer();
    await request(server)
      .post('/api/model-groups')
      .set('Cookie', tenant.cookie)
      .send({ name: 'Fast group', slug: 'fast' })
      .expect(201);

    const scoped = await request(server)
      .get('/api/model-groups')
      .set('Cookie', maintainerCookie)
      .set(WORKSPACE_USER_ID, tenant.id)
      .expect(200);
    const unscoped = await request(server)
      .get('/api/model-groups')
      .set('Cookie', maintainerCookie)
      .expect(200);

    expect(scoped.body.map((group: { slug: string }) => group.slug)).toEqual(['fast']);
    expect(unscoped.body).toEqual([]);
    expect(scoped.headers['set-cookie']).toBeUndefined();
  });

  it('ignores the workspace on Maintainer-only endpoints', async () => {
    await request(app.getHttpServer())
      .get('/api/users')
      .set('Cookie', maintainerCookie)
      .set(WORKSPACE_USER_ID, UNKNOWN_USER_ID)
      .expect(200);
  });
});
