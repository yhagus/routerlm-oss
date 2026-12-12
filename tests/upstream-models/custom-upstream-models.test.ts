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
const LINUS = { email: 'linus@example.com', password: "linus's password" };

const MODEL_FIELDS = {
  capabilities: ['tools'],
  contextSize: 128_000,
  maxOutputTokens: 8_000,
  inputPrice: 1,
  outputPrice: 2,
  cacheReadPrice: 0.1,
  cacheWritePrice: 1,
};

const ACME = {
  slug: 'acme',
  name: 'Acme AI',
  endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.acme.example/v1' }],
  authStyle: 'bearer',
};

describe('Global and custom Upstream Models (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let grace: SignedInUser;
  let linus: SignedInUser;
  let globalProviderId: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    grace = await signInNewTenant(app, maintainerCookie, GRACE);
    linus = await signInNewTenant(app, maintainerCookie, LINUS);
  });

  beforeEach(async () => {
    await deleteAllProviders(app);
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', maintainerCookie)
      .send(ACME)
      .expect(201);
    globalProviderId = provider.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  function addUpstreamModel(
    cookie: string,
    upstreamModelId: string,
    providerId = globalProviderId,
  ) {
    return request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, upstreamModelId, ...MODEL_FIELDS });
  }

  async function listedUpstreamModels(
    cookie: string,
  ): Promise<{ upstreamModelId: string; userId: string | null }[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/upstream-models')
      .set('Cookie', cookie)
      .expect(200);
    return listed.body.map((model: { upstreamModelId: string; userId: string | null }) => ({
      upstreamModelId: model.upstreamModelId,
      userId: model.userId,
    }));
  }

  it('lets a Tenant add custom Upstream Models on a global Provider, seen only by them', async () => {
    await addUpstreamModel(maintainerCookie, 'acme-large').expect(201);
    await addUpstreamModel(grace.cookie, 'acme-large').expect(201);
    await addUpstreamModel(grace.cookie, 'acme-private').expect(201);
    await addUpstreamModel(linus.cookie, 'acme-private').expect(201);
    await addUpstreamModel(grace.cookie, 'acme-private').expect(409);

    expect(await listedUpstreamModels(grace.cookie)).toEqual([
      { upstreamModelId: 'acme-large', userId: null },
      { upstreamModelId: 'acme-large', userId: grace.id },
      { upstreamModelId: 'acme-private', userId: grace.id },
    ]);
    expect(await listedUpstreamModels(maintainerCookie)).toEqual([
      { upstreamModelId: 'acme-large', userId: null },
    ]);
  });

  it("adds a custom Upstream Model when a Maintainer adds one inside a Tenant's workspace", async () => {
    const added = await addUpstreamModel(maintainerCookie, 'acme-private')
      .set('X-Workspace-User-Id', grace.id)
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/upstream-models/${added.body.id}`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', grace.id)
      .expect(204);

    expect(added.body.userId).toBe(grace.id);
  });

  it('keeps global Upstream Models read-only for a Tenant', async () => {
    const server = app.getHttpServer();
    const global = await addUpstreamModel(maintainerCookie, 'acme-large').expect(201);

    await request(server)
      .patch(`/api/upstream-models/${global.body.id}`)
      .set('Cookie', grace.cookie)
      .send({ isEnabled: false })
      .expect(403);
    await request(server)
      .delete(`/api/upstream-models/${global.body.id}`)
      .set('Cookie', grace.cookie)
      .expect(403);
    await request(server)
      .patch(`/api/upstream-models/${global.body.id}`)
      .set('Cookie', maintainerCookie)
      .send({ isEnabled: false })
      .expect(200);
  });

  it("answers 404 to any change of another User's custom Upstream Model or Provider", async () => {
    const server = app.getHttpServer();
    const custom = await addUpstreamModel(grace.cookie, 'acme-private').expect(201);
    const graceProvider = await request(server)
      .post('/api/providers')
      .set('Cookie', grace.cookie)
      .send({ ...ACME, slug: 'graces-lab' })
      .expect(201);

    await request(server)
      .patch(`/api/upstream-models/${custom.body.id}`)
      .set('Cookie', linus.cookie)
      .send({ isEnabled: false })
      .expect(404);
    await request(server)
      .delete(`/api/upstream-models/${custom.body.id}`)
      .set('Cookie', maintainerCookie)
      .expect(404);
    await addUpstreamModel(linus.cookie, 'lab-model', graceProvider.body.id).expect(404);
    await addUpstreamModel(grace.cookie, 'lab-model', graceProvider.body.id).expect(201);
    await request(server)
      .delete(`/api/upstream-models/${custom.body.id}`)
      .set('Cookie', grace.cookie)
      .expect(204);
  });

  it("shows the Pricing Windows of another User's custom Upstream Model to no one else", async () => {
    const server = app.getHttpServer();
    const custom = await addUpstreamModel(grace.cookie, 'acme-private').expect(201);

    await request(server)
      .get(`/api/upstream-models/${custom.body.id}/pricing-windows`)
      .set('Cookie', linus.cookie)
      .expect(404);
    await request(server)
      .get(`/api/upstream-models/${custom.body.id}/pricing-windows`)
      .set('Cookie', grace.cookie)
      .expect(200);
  });

  it("shows a Maintainer in a Tenant's workspace the Pricing Windows of the Tenant's custom Upstream Model", async () => {
    const custom = await addUpstreamModel(grace.cookie, 'acme-private').expect(201);

    await request(app.getHttpServer())
      .get(`/api/upstream-models/${custom.body.id}/pricing-windows`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', grace.id)
      .expect(200);
  });
});
