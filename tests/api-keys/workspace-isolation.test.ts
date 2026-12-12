import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createApiKey } from '@tests/support/api-keys';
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

describe('API Keys in a User workspace (e2e)', () => {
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
    await truncateTables(app, sql.raw('api_keys'));
    await deleteAllModels(app);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createModelInGroup(
    cookie: string,
    name: string,
  ): Promise<{ modelId: string; groupId: string }> {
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
    return { modelId: model.body.id, groupId: group.body.id };
  }

  it("lists only the User's own API Keys and Models to choose from", async () => {
    await createModelInGroup(maintainerCookie, 'smart');
    await createApiKey(app, maintainerCookie, { name: 'CI' });

    const keys = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const modelChoices = await request(app.getHttpServer())
      .get('/api/api-keys/model-choices')
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(keys.body).toEqual([]);
    expect(modelChoices.body).toEqual([]);
  });

  it("lets a Maintainer create an API Key for a Tenant's Model inside their workspace", async () => {
    const { modelId } = await createModelInGroup(tenant.cookie, 'smart');

    await request(app.getHttpServer())
      .post('/api/api-keys')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ name: 'CI', allowedModelIds: [modelId] })
      .expect(201);
    const tenantKeys = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(tenantKeys.body.map((key: { name: string }) => key.name)).toEqual(['CI']);
  });

  it("keeps another User's API Key and its Model Allowances out of reach", async () => {
    const { modelId } = await createModelInGroup(maintainerCookie, 'smart');
    const key = await createApiKey(app, maintainerCookie, {
      name: 'CI',
      allowedModelIds: [modelId],
      modelAllowances: [{ modelIds: [modelId], spendLimit: 5 }],
    });
    const keys = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', maintainerCookie)
      .expect(200);
    const allowanceId = keys.body[0].modelAllowances[0].id;
    const server = app.getHttpServer();

    await request(server)
      .get(`/api/api-keys/${key.id}/key`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .patch(`/api/api-keys/${key.id}`)
      .set('Cookie', tenant.cookie)
      .send({ name: 'mine' })
      .expect(404);
    await request(server)
      .post(`/api/api-keys/${key.id}/rotate`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .get(`/api/api-keys/${key.id}/rotations`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/api-keys/${key.id}/allowances`)
      .set('Cookie', tenant.cookie)
      .send({ modelIds: [modelId] })
      .expect(404);
    await request(server)
      .patch(`/api/api-keys/${key.id}/allowances/${allowanceId}`)
      .set('Cookie', tenant.cookie)
      .send({ spendLimit: 50 })
      .expect(404);
    await request(server)
      .delete(`/api/api-keys/${key.id}/allowances/${allowanceId}`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/api-keys/${key.id}/response-cache/clear`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .post(`/api/api-keys/${key.id}/revoke`)
      .set('Cookie', tenant.cookie)
      .expect(404);

    const revealed = await request(server)
      .get(`/api/api-keys/${key.id}/key`)
      .set('Cookie', maintainerCookie)
      .expect(200);
    expect(revealed.body).toEqual({ key: key.key });
  });

  it("refuses another User's Models and Model Groups for an API Key and its Model Allowances", async () => {
    const { modelId, groupId } = await createModelInGroup(maintainerCookie, 'smart');
    const ownKey = await createApiKey(app, tenant.cookie, { name: 'Laptop' });
    const server = app.getHttpServer();

    await request(server)
      .post('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .send({ name: 'CI', allowedModelIds: [modelId] })
      .expect(400);
    await request(server)
      .post('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .send({ name: 'CI', allowedModelGroupIds: [groupId] })
      .expect(400);
    await request(server)
      .patch(`/api/api-keys/${ownKey.id}`)
      .set('Cookie', tenant.cookie)
      .send({ allowedModelIds: [modelId] })
      .expect(400);
    const refused = await request(server)
      .post(`/api/api-keys/${ownKey.id}/allowances`)
      .set('Cookie', tenant.cookie)
      .send({ modelIds: [modelId], addToAllowedModels: true })
      .expect(400);

    expect(refused.body.message).toBe('Unknown Model in modelIds');
  });

  it("credits a Maintainer, not the owner, with creating and rotating a Tenant's API Key", async () => {
    const server = app.getHttpServer();
    const created = await request(server)
      .post('/api/api-keys')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ name: 'CI' })
      .expect(201);
    await request(server)
      .post(`/api/api-keys/${created.body.id}/rotate`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .expect(201);

    const keys = await request(server)
      .get('/api/api-keys')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const rotations = await request(server)
      .get(`/api/api-keys/${created.body.id}/rotations`)
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(keys.body).toEqual([
      expect.objectContaining({ createdBy: expect.objectContaining({ email: ADA.email }) }),
    ]);
    expect(rotations.body).toEqual([
      expect.objectContaining({ rotatedBy: expect.objectContaining({ email: ADA.email }) }),
    ]);
  });
});
