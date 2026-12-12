import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  setUpFirstUser,
  type SignedInUser,
  signInNewTenant,
} from '@tests/support/test-app';
import { deleteAllProviders, deleteAllUpstreamData } from '@tests/support/upstream';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };
const UNKNOWN_RESET_ID = '00000000-0000-4000-8000-000000000000';
const IDEMPOTENCY_KEY = '11111111-1111-4111-8111-111111111111';

describe('Provider Accounts in a User workspace (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let tenant: SignedInUser;
  let providerId: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    tenant = await signInNewTenant(app, maintainerCookie, GRACE);
  });

  beforeEach(async () => {
    await deleteAllProviders(app);
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', maintainerCookie)
      .send({
        slug: 'acme',
        name: 'Acme AI',
        endpoints: [
          { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.acme.example/v1' },
        ],
        authStyle: 'bearer',
      })
      .expect(201);
    providerId = provider.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  async function addAccount(cookie: string, name: string): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/provider-accounts')
      .set('Cookie', cookie)
      .send({ providerId, name, key: 'sk-acme-0123456789abcdefWXYZ' })
      .expect(201);
    return created.body.id;
  }

  async function listedAccountNames(cookie: string): Promise<string[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', cookie)
      .expect(200);
    return listed.body.map((account: { name: string }) => account.name);
  }

  it('lists only the Provider Accounts of the signed-in User', async () => {
    await addAccount(maintainerCookie, 'Ada main');
    const tenantAccount = await request(app.getHttpServer())
      .post('/api/provider-accounts')
      .set('Cookie', tenant.cookie)
      .send({ providerId, name: 'Grace main', key: 'sk-acme-0123456789abcdefWXYZ' })
      .expect(201);

    expect(tenantAccount.body.userId).toBe(tenant.id);
    expect(await listedAccountNames(tenant.cookie)).toEqual(['Grace main']);
    expect(await listedAccountNames(maintainerCookie)).toEqual(['Ada main']);
  });

  it("lets a Maintainer add and change a Provider Account inside a Tenant's workspace", async () => {
    const server = app.getHttpServer();

    const added = await request(server)
      .post('/api/provider-accounts')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ providerId, name: 'Grace main', key: 'sk-acme-0123456789abcdefWXYZ' })
      .expect(201);
    await request(server)
      .patch(`/api/provider-accounts/${added.body.id}`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ name: 'Grace backup' })
      .expect(200);

    expect(added.body.userId).toBe(tenant.id);
    expect(await listedAccountNames(tenant.cookie)).toEqual(['Grace backup']);
    expect(await listedAccountNames(maintainerCookie)).toEqual([]);
  });

  it("answers 404 to every change of another User's Provider Account", async () => {
    const accountId = await addAccount(maintainerCookie, 'Ada main');
    const server = app.getHttpServer();

    await request(server)
      .patch(`/api/provider-accounts/${accountId}`)
      .set('Cookie', tenant.cookie)
      .send({ name: 'Stolen' })
      .expect(404);
    await request(server)
      .delete(`/api/provider-accounts/${accountId}`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/provider-accounts/${accountId}/plan`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/provider-accounts/${accountId}/quota-reading`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/provider-accounts/${accountId}/usage-resets/${UNKNOWN_RESET_ID}/use`)
      .set('Cookie', tenant.cookie)
      .send({ idempotencyKey: IDEMPOTENCY_KEY })
      .expect(404);

    expect(await listedAccountNames(maintainerCookie)).toEqual(['Ada main']);
  });
});
