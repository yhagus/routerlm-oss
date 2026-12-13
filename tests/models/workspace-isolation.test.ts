import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  createTestApp,
  setUpFirstUser,
  type SignedInUser,
  signInNewTenant,
} from '@tests/support/test-app';
import {
  deleteAllModels,
  deleteAllProviders,
  deleteAllUpstreamData,
} from '@tests/support/upstream';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const GRACE = { email: 'grace@example.com', password: "grace's password" };

const ACME = {
  slug: 'acme',
  name: 'Acme AI',
  endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.acme.example/v1' }],
  authStyle: 'bearer',
};

const UPSTREAM_MODEL_FIELDS = {
  capabilities: ['tools'],
  contextSize: 128_000,
  maxOutputTokens: 8_000,
  inputPrice: 1,
  outputPrice: 2,
  cacheReadPrice: 0.1,
  cacheWritePrice: 1,
};

describe('Models, Routes and Model Groups in a User workspace (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let tenant: SignedInUser;
  let globalUpstreamModelId: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    tenant = await signInNewTenant(app, maintainerCookie, GRACE);
  });

  beforeEach(async () => {
    await deleteAllModels(app);
    await deleteAllProviders(app);
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', maintainerCookie)
      .send(ACME)
      .expect(201);
    globalUpstreamModelId = await addUpstreamModel(
      maintainerCookie,
      provider.body.id,
      'acme-large',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  async function addUpstreamModel(
    cookie: string,
    providerId: string,
    upstreamModelId: string,
  ): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, upstreamModelId, ...UPSTREAM_MODEL_FIELDS })
      .expect(201);
    return created.body.id;
  }

  function createModelGroup(cookie: string, slug: string) {
    return request(app.getHttpServer())
      .post('/api/model-groups')
      .set('Cookie', cookie)
      .send({ name: `${slug} group`, slug });
  }

  function createModel(cookie: string, name: string, groupIds: string[]) {
    return request(app.getHttpServer())
      .post('/api/models')
      .set('Cookie', cookie)
      .send({ name, groupIds });
  }

  async function createModelWithRoute(cookie: string, name: string, slug: string) {
    const group = await createModelGroup(cookie, slug).expect(201);
    const model = await createModel(cookie, name, [group.body.id]).expect(201);
    const detail = await request(app.getHttpServer())
      .post(`/api/models/${model.body.id}/routes`)
      .set('Cookie', cookie)
      .send({ upstreamModelId: globalUpstreamModelId })
      .expect(201);
    return { groupId: group.body.id, modelId: model.body.id, routeId: detail.body.routes[0].id };
  }

  it('lets two Users use the same Model name and Model Group slug, but not one User twice', async () => {
    await createModelWithRoute(maintainerCookie, 'smart', 'fast');
    const tenantGroup = await createModelGroup(tenant.cookie, 'fast').expect(201);
    await createModel(tenant.cookie, 'smart', [tenantGroup.body.id]).expect(201);

    await createModelGroup(tenant.cookie, 'fast').expect(409);
    await createModel(tenant.cookie, 'smart', [tenantGroup.body.id]).expect(409);
  });

  it("lets a Maintainer build a Model with a Route inside a Tenant's workspace", async () => {
    const server = app.getHttpServer();
    const group = await createModelGroup(maintainerCookie, 'fast')
      .set('X-Workspace-User-Id', tenant.id)
      .expect(201);
    const model = await createModel(maintainerCookie, 'smart', [group.body.id])
      .set('X-Workspace-User-Id', tenant.id)
      .expect(201);
    await request(server)
      .post(`/api/models/${model.body.id}/routes`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', tenant.id)
      .send({ upstreamModelId: globalUpstreamModelId })
      .expect(201);

    const detail = await request(server)
      .get(`/api/models/${model.body.id}`)
      .set('Cookie', tenant.cookie)
      .expect(200);
    const ownModels = await request(server)
      .get('/api/models')
      .set('Cookie', maintainerCookie)
      .expect(200);

    expect(detail.body.userId).toBe(tenant.id);
    expect(detail.body.routes).toHaveLength(1);
    expect(ownModels.body).toEqual([]);
  });

  it("lists only the User's own Models and Model Groups", async () => {
    await createModelWithRoute(maintainerCookie, 'smart', 'fast');

    const models = await request(app.getHttpServer())
      .get('/api/models')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const groups = await request(app.getHttpServer())
      .get('/api/model-groups')
      .set('Cookie', tenant.cookie)
      .expect(200);

    expect(models.body).toEqual([]);
    expect(groups.body).toEqual([]);
  });

  it("keeps another User's Model, Routes and Model Group out of reach", async () => {
    const { groupId, modelId, routeId } = await createModelWithRoute(
      maintainerCookie,
      'smart',
      'fast',
    );
    const server = app.getHttpServer();

    const path = `/api/models/${modelId}/personas`;
    const draft = { name: 'Guide', instructions: 'Help out.' };
    await request(server)
      .post(path + '/preview')
      .set('Cookie', tenant.cookie)
      .send({ instructions: '{{model_name}}', groupId })
      .expect(404);
    const persona = await request(server)
      .post(path)
      .set('Cookie', maintainerCookie)
      .send(draft)
      .expect(201);
    await request(server).post(path).set('Cookie', tenant.cookie).send(draft).expect(404);
    await request(server)
      .delete(path + '/' + persona.body.id)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server)
      .patch('/api/models/' + modelId)
      .set('Cookie', tenant.cookie)
      .send({ selectedPersonaId: persona.body.id })
      .expect(404);
    await request(server)
      .patch(path + '/' + persona.body.id)
      .set('Cookie', tenant.cookie)
      .send(draft)
      .expect(404);
    await request(server).get(`/api/models/${modelId}`).set('Cookie', tenant.cookie).expect(404);
    await request(server)
      .patch(`/api/models/${modelId}`)
      .set('Cookie', tenant.cookie)
      .send({ name: 'mine', personaEnabled: false })
      .expect(404);
    await request(server)
      .post(`/api/models/${modelId}/routes`)
      .set('Cookie', tenant.cookie)
      .send({ upstreamModelId: globalUpstreamModelId })
      .expect(404);
    await request(server)
      .patch(`/api/models/${modelId}/routes/${routeId}`)
      .set('Cookie', tenant.cookie)
      .send({ isEnabled: false })
      .expect(404);
    await request(server)
      .put(`/api/models/${modelId}/route-order`)
      .set('Cookie', tenant.cookie)
      .send({ routeIds: [routeId] })
      .expect(404);
    await request(server)
      .delete(`/api/models/${modelId}/routes/${routeId}`)
      .set('Cookie', tenant.cookie)
      .expect(404);
    await request(server).delete(`/api/models/${modelId}`).set('Cookie', tenant.cookie).expect(404);
    await request(server)
      .patch(`/api/model-groups/${groupId}`)
      .set('Cookie', tenant.cookie)
      .send({ name: 'mine' })
      .expect(404);
    await request(server)
      .delete(`/api/model-groups/${groupId}`)
      .set('Cookie', tenant.cookie)
      .expect(404);

    const untouched = await request(server)
      .get(`/api/models/${modelId}`)
      .set('Cookie', maintainerCookie)
      .expect(200);
    expect(untouched.body).toMatchObject({ name: 'smart', groups: [{ id: groupId }] });
    expect(untouched.body.routes).toHaveLength(1);
  });

  it("refuses another User's Model Group for a Model", async () => {
    const { groupId } = await createModelWithRoute(maintainerCookie, 'smart', 'fast');

    const refused = await createModel(tenant.cookie, 'smart', [groupId]).expect(404);

    expect(refused.body.message).toBe('Model Group not found');
  });

  it("routes to global and own custom Upstream Models, never another User's", async () => {
    const tenantGroup = await createModelGroup(tenant.cookie, 'fast').expect(201);
    const tenantModel = await createModel(tenant.cookie, 'smart', [tenantGroup.body.id]).expect(
      201,
    );
    const maintainerGroup = await createModelGroup(maintainerCookie, 'fast').expect(201);
    const maintainerModel = await createModel(maintainerCookie, 'smart', [
      maintainerGroup.body.id,
    ]).expect(201);
    const providers = await request(app.getHttpServer())
      .get('/api/providers')
      .set('Cookie', tenant.cookie)
      .expect(200);
    const tenantCustomUpstreamModelId = await addUpstreamModel(
      tenant.cookie,
      providers.body[0].id,
      'acme-private',
    );

    await request(app.getHttpServer())
      .post(`/api/models/${tenantModel.body.id}/routes`)
      .set('Cookie', tenant.cookie)
      .send({ upstreamModelId: globalUpstreamModelId })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/models/${tenantModel.body.id}/routes`)
      .set('Cookie', tenant.cookie)
      .send({ upstreamModelId: tenantCustomUpstreamModelId })
      .expect(201);
    const refused = await request(app.getHttpServer())
      .post(`/api/models/${maintainerModel.body.id}/routes`)
      .set('Cookie', maintainerCookie)
      .send({ upstreamModelId: tenantCustomUpstreamModelId })
      .expect(404);

    expect(refused.body.message).toBe('Upstream Model not found');
  });
});
