import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  deleteAllUsers,
  sessionCookieOf,
  setUpFirstUser,
} from '@tests/support/test-app';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };
const ANY_ID = '00000000-0000-4000-8000-000000000000';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

const MAINTAINER_ONLY_ENDPOINTS: [Method, string][] = [
  ['get', '/api/users'],
  ['post', '/api/users'],
  ['patch', `/api/users/${ANY_ID}`],
  ['put', `/api/users/${ANY_ID}/password`],
  ['delete', `/api/users/${ANY_ID}`],
  ['get', '/api/settings/terms-risk-providers'],
  ['put', '/api/settings/terms-risk-providers'],
  ['delete', '/api/settings/terms-risk-providers'],
  ['get', '/api/pricing-windows'],
  ['post', '/api/pricing-windows'],
  ['patch', `/api/pricing-windows/${ANY_ID}`],
  ['delete', `/api/pricing-windows/${ANY_ID}`],
  ['put', `/api/upstream-models/${ANY_ID}/pricing-windows`],
  ['get', '/api/catalog/gaps'],
];

describe('Maintainer-only endpoints (e2e)', () => {
  let app: NestNodeApplication;
  let tenantCookie: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUsers(app);
    const server = app.getHttpServer();
    const maintainerCookie = await setUpFirstUser(app, ADA);
    await request(server).post('/api/users').set('Cookie', maintainerCookie).send(GRACE);
    tenantCookie = sessionCookieOf(
      await request(server).post('/api/auth/login').send(GRACE).expect(200),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(MAINTAINER_ONLY_ENDPOINTS)('refuses a Tenant on %s %s', async (method, path) => {
    await request(app.getHttpServer())
      [method](path)
      .set('Cookie', tenantCookie)
      .send({})
      .expect(403);
  });

  it("lets a Tenant read an Upstream Model's Pricing Windows", async () => {
    await request(app.getHttpServer())
      .get(`/api/upstream-models/${ANY_ID}/pricing-windows`)
      .set('Cookie', tenantCookie)
      .expect(404);
  });
});
