import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createIntegration } from '@tests/support/integrations';
import {
  createTestApp,
  setUpFirstUser,
  type SignedInUser,
  signInNewTenant,
} from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllModels, deleteAllUpstreamData } from '@tests/support/upstream';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };

describe('Integrations in a User workspace (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let tenant: SignedInUser;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    tenant = await signInNewTenant(app, maintainerCookie, GRACE);
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('integrations, api_keys'));
    await deleteAllModels(app);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createModelInGroup(cookie: string, name: string): Promise<string> {
    const group = await request(app.getHttpServer())
      .post('/api/model-groups')
      .set('Cookie', cookie)
      .send({ name: 'Everyday', slug: 'everyday' })
      .expect(201);
    const model = await request(app.getHttpServer())
      .post('/api/models')
      .set('Cookie', cookie)
      .send({ name, groupIds: [group.body.id] })
      .expect(201);
    return model.body.id;
  }

  it("lists only the User's own Integrations", async () => {
    await createIntegration(app, maintainerCookie);

    const listed = await request(app.getHttpServer())
      .get('/api/integrations')
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(listed.body).toEqual([]);
  });

  it("lets a Maintainer create an Integration for a Tenant's Model inside their workspace", async () => {
    const modelId = await createModelInGroup(tenant.cookie, 'smart');

    await request(app.getHttpServer())
      .post('/api/integrations')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ name: 'Acme SaaS', allowedModelIds: [modelId] })
      .expect(201);
    const tenantIntegrations = await request(app.getHttpServer())
      .get('/api/integrations')
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(
      tenantIntegrations.body.map((integration: { name: string }) => integration.name),
    ).toEqual(['Acme SaaS']);
  });

  it("keeps another User's Integration out of reach", async () => {
    const integration = await createIntegration(app, maintainerCookie);
    const server = app.getHttpServer();
    const path = `/api/integrations/${integration.id}`;

    await request(server).get(path).set('Cookie', tenant.cookie).expect(404);
    await request(server).get(`${path}/rotations`).set('Cookie', tenant.cookie).expect(404);
    await request(server).get(`${path}/customers`).set('Cookie', tenant.cookie).expect(404);
    await request(server).get(`${path}/models`).set('Cookie', tenant.cookie).expect(404);
    await request(server)
      .patch(path)
      .set('Cookie', tenant.cookie)
      .send({ name: 'mine' })
      .expect(404);
    await request(server).post(`${path}/rotate`).set('Cookie', tenant.cookie).expect(404);
    await request(server).post(`${path}/disable`).set('Cookie', tenant.cookie).expect(404);
    await request(server).post(`${path}/enable`).set('Cookie', tenant.cookie).expect(404);
    await request(server).delete(path).set('Cookie', tenant.cookie).expect(404);

    const untouched = await request(server).get(path).set('Cookie', maintainerCookie).expect(200);
    expect(untouched.body).toMatchObject({ name: 'Acme SaaS', disabledAt: null });
  });

  it("refuses another User's Models for an Integration and its customer keys", async () => {
    const maintainerModelId = await createModelInGroup(maintainerCookie, 'smart');
    const ownIntegration = await createIntegration(app, tenant.cookie);
    const server = app.getHttpServer();

    await request(server)
      .post('/api/integrations')
      .set('Cookie', tenant.cookie)
      .send({ name: 'Acme SaaS', allowedModelIds: [maintainerModelId] })
      .expect(400);
    await request(server)
      .patch(`/api/integrations/${ownIntegration.id}`)
      .set('Cookie', tenant.cookie)
      .send({ allowedModelIds: [maintainerModelId] })
      .expect(400);
    const refused = await request(server)
      .post('/integration/v1/keys')
      .set('Authorization', `Bearer ${ownIntegration.secret}`)
      .send({ customerId: 'cus_1', allowedModelIds: [maintainerModelId] })
      .expect(400);

    expect(refused.body.code).toBe('INVALID_ARGUMENT');
  });

  it("issues customer keys in the Integration owner's workspace", async () => {
    const integration = await createIntegration(app, tenant.cookie);

    await request(app.getHttpServer())
      .post('/integration/v1/keys')
      .set('Authorization', `Bearer ${integration.secret}`)
      .send({ customerId: 'cus_1' })
      .expect(201);

    const tenantKeys = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const maintainerKeys = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', maintainerCookie)
      .expect(200);
    expect(tenantKeys.body).toEqual([expect.objectContaining({ customerId: 'cus_1' })]);
    expect(maintainerKeys.body).toEqual([]);
  });

  it("offers an Integration that allows every Model only its owner's Models", async () => {
    await createModelInGroup(maintainerCookie, 'smart');
    const tenantModelId = await createModelInGroup(tenant.cookie, 'fast');
    const integration = await createIntegration(app, tenant.cookie);

    const listed = await request(app.getHttpServer())
      .get(`/api/integrations/${integration.id}/models`)
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(listed.body.models).toEqual([expect.objectContaining({ id: tenantModelId })]);
  });

  it("credits a Maintainer, not the owner, with creating and rotating a Tenant's Integration", async () => {
    const server = app.getHttpServer();
    const created = await request(server)
      .post('/api/integrations')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ name: 'Acme SaaS' })
      .expect(201);
    await request(server)
      .post(`/api/integrations/${created.body.id}/rotate`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .expect(201);

    const integrations = await request(server)
      .get('/api/integrations')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const rotations = await request(server)
      .get(`/api/integrations/${created.body.id}/rotations`)
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(integrations.body).toEqual([
      expect.objectContaining({ createdBy: expect.objectContaining({ email: ADA.email }) }),
    ]);
    expect(rotations.body).toEqual([
      expect.objectContaining({ rotatedBy: expect.objectContaining({ email: ADA.email }) }),
    ]);
  });
});
