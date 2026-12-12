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

function providerWithSlug(slug: string) {
  return {
    slug,
    name: `Provider ${slug}`,
    endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: `https://${slug}.example/v1` }],
    authStyle: 'bearer',
  };
}

describe('Global and custom Providers (e2e)', () => {
  let app: NestNodeApplication;
  let maintainerCookie: string;
  let grace: SignedInUser;
  let linus: SignedInUser;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainerCookie = await setUpFirstUser(app, ADA);
    grace = await signInNewTenant(app, maintainerCookie, GRACE);
    linus = await signInNewTenant(app, maintainerCookie, LINUS);
  });

  beforeEach(async () => {
    await deleteAllProviders(app);
  });

  afterAll(async () => {
    await app.close();
  });

  function addProvider(cookie: string, slug: string) {
    return request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send(providerWithSlug(slug));
  }

  async function listedProviders(
    cookie: string,
  ): Promise<{ slug: string; userId: string | null }[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/providers')
      .set('Cookie', cookie)
      .expect(200);
    return listed.body.map((provider: { slug: string; userId: string | null }) => ({
      slug: provider.slug,
      userId: provider.userId,
    }));
  }

  it('lists the global Providers and only the custom Providers of the signed-in User', async () => {
    await addProvider(maintainerCookie, 'acme').expect(201);
    await addProvider(grace.cookie, 'graces-lab').expect(201);
    await addProvider(linus.cookie, 'linus-lab').expect(201);

    expect(await listedProviders(grace.cookie)).toEqual([
      { slug: 'acme', userId: null },
      { slug: 'graces-lab', userId: grace.id },
    ]);
    expect(await listedProviders(maintainerCookie)).toEqual([{ slug: 'acme', userId: null }]);
  });

  it('refuses a custom slug a global Provider holds, and lets two Tenants share one', async () => {
    await addProvider(maintainerCookie, 'acme').expect(201);

    await addProvider(grace.cookie, 'acme').expect(409);
    await addProvider(grace.cookie, 'my-lab').expect(201);
    await addProvider(linus.cookie, 'my-lab').expect(201);
    await addProvider(grace.cookie, 'my-lab').expect(409);
  });

  it('refuses a global slug a custom Provider holds', async () => {
    await addProvider(grace.cookie, 'my-lab').expect(201);

    await addProvider(maintainerCookie, 'my-lab').expect(409);
  });

  it('keeps global Providers read-only for a Tenant and changeable for a Maintainer', async () => {
    const server = app.getHttpServer();
    const global = await addProvider(maintainerCookie, 'acme').expect(201);

    await request(server)
      .patch(`/api/providers/${global.body.id}`)
      .set('Cookie', grace.cookie)
      .send({ isEnabled: false })
      .expect(403);
    await request(server)
      .delete(`/api/providers/${global.body.id}`)
      .set('Cookie', grace.cookie)
      .expect(403);
    await request(server)
      .patch(`/api/providers/${global.body.id}`)
      .set('Cookie', maintainerCookie)
      .send({ isEnabled: false })
      .expect(200);
  });

  it("answers 404 to any change of another User's custom Provider", async () => {
    const server = app.getHttpServer();
    const custom = await addProvider(grace.cookie, 'graces-lab').expect(201);

    await request(server)
      .patch(`/api/providers/${custom.body.id}`)
      .set('Cookie', linus.cookie)
      .send({ name: 'Mine now' })
      .expect(404);
    await request(server)
      .delete(`/api/providers/${custom.body.id}`)
      .set('Cookie', maintainerCookie)
      .expect(404);
    await request(server)
      .post('/api/provider-accounts')
      .set('Cookie', linus.cookie)
      .send({ providerId: custom.body.id, key: 'sk-lab-0123456789abcdefWXYZ' })
      .expect(404);
    await request(server)
      .patch(`/api/providers/${custom.body.id}`)
      .set('Cookie', grace.cookie)
      .send({ name: 'Still mine' })
      .expect(200);
  });

  it("lets a Maintainer add a custom Provider inside a Tenant's workspace and still edit globals", async () => {
    const server = app.getHttpServer();
    const global = await addProvider(maintainerCookie, 'acme').expect(201);

    const added = await request(server)
      .post('/api/providers')
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', grace.id)
      .send(providerWithSlug('graces-lab'))
      .expect(201);
    await request(server)
      .patch(`/api/providers/${added.body.id}`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', grace.id)
      .send({ name: 'Renamed for Grace' })
      .expect(200);
    await request(server)
      .patch(`/api/providers/${global.body.id}`)
      .set('Cookie', maintainerCookie)
      .set('X-Workspace-User-Id', grace.id)
      .send({ isEnabled: false })
      .expect(200);

    expect(added.body.userId).toBe(grace.id);
    expect(await listedProviders(grace.cookie)).toEqual([
      { slug: 'acme', userId: null },
      { slug: 'graces-lab', userId: grace.id },
    ]);
  });
});
