import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { models } from '@/db/schemas';
import { authenticateWithApiKey, createApiKey } from '@tests/support/api-keys';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('Editing an API Key (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let adaCookie: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('api_keys, models'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await app.close();
  });

  it('changes the name, expiry and allowed Models, and signs the key in with the new restriction', async () => {
    const [model] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'smart' })
      .returning();
    const created = await createApiKey(app, adaCookie);

    const edited = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({
        name: 'Nightly',
        expiresAt: '2999-01-01T00:00:00.000Z',
        allowedModelIds: [model.id],
      })
      .expect(200);

    expect(edited.body).toMatchObject({
      id: created.id,
      name: 'Nightly',
      expiresAt: '2999-01-01T00:00:00.000Z',
      allowedModels: [{ id: model.id, name: 'smart' }],
      isCopyable: true,
    });
    await expect(authenticateWithApiKey(app, created.key)).resolves.toMatchObject({
      user: { apiKeyName: 'Nightly', allowedModelIds: [model.id] },
    });
  });

  it('grants and withdraws Direct Upstream Access, signing the key in with it', async () => {
    const created = await createApiKey(app, adaCookie);

    const granted = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ directUpstreamAccess: true })
      .expect(200);

    expect(granted.body).toMatchObject({ directUpstreamAccess: true });
    await expect(authenticateWithApiKey(app, created.key)).resolves.toMatchObject({
      user: { hasDirectUpstreamAccess: true },
    });
    const withdrawn = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ directUpstreamAccess: false })
      .expect(200);
    expect(withdrawn.body).toMatchObject({ directUpstreamAccess: false });
  });

  it('defaults spendLimitMode to cap and switches between cap and fallback', async () => {
    const created = await createApiKey(app, adaCookie);
    await expect(authenticateWithApiKey(app, created.key)).resolves.toMatchObject({
      user: { spendLimitMode: 'cap' },
    });

    const switched = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ spendLimitMode: 'fallback' })
      .expect(200);

    expect(switched.body).toMatchObject({ spendLimitMode: 'fallback' });
    await expect(authenticateWithApiKey(app, created.key)).resolves.toMatchObject({
      user: { spendLimitMode: 'fallback' },
    });

    const reverted = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ spendLimitMode: 'cap' })
      .expect(200);
    expect(reverted.body).toMatchObject({ spendLimitMode: 'cap' });
  });

  it('clears the expiry when sent null', async () => {
    const created = await createApiKey(app, adaCookie, {
      name: 'CI',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });

    const edited = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ expiresAt: null })
      .expect(200);

    expect(edited.body).toMatchObject({ name: 'CI', expiresAt: null });
  });

  it('rejects an edit that changes nothing', async () => {
    const created = await createApiKey(app, adaCookie);

    await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({})
      .expect(400);
  });

  it('rejects an allowed Model that does not exist', async () => {
    const created = await createApiKey(app, adaCookie);

    await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ allowedModelIds: [UNKNOWN_ID] })
      .expect(400);
  });

  it('rejects an allowed Model Group that does not exist', async () => {
    const created = await createApiKey(app, adaCookie);

    await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ allowedModelGroupIds: [UNKNOWN_ID] })
      .expect(400);
  });

  it('refuses removing a Model from the allowed Models while a Model Allowance holds it', async () => {
    const [smart] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'smart' })
      .returning();
    const [fast] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name: 'fast' })
      .returning();
    const created = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id],
    });
    await request(app.getHttpServer())
      .post(`/api/api-keys/${created.id}/allowances`)
      .set('Cookie', adaCookie)
      .send({ modelIds: [smart.id] })
      .expect(201);

    const edited = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ allowedModelIds: [fast.id] })
      .expect(400);

    expect(edited.body.message).toBe(
      "A Model held by a Model Allowance can't be removed from the API Key's Allowed Models.",
    );
  });

  it('refuses to change a revoked key', async () => {
    const created = await createApiKey(app, adaCookie);
    await request(app.getHttpServer())
      .post(`/api/api-keys/${created.id}/revoke`)
      .set('Cookie', adaCookie)
      .expect(204);

    const edited = await request(app.getHttpServer())
      .patch(`/api/api-keys/${created.id}`)
      .set('Cookie', adaCookie)
      .send({ name: 'Nightly' })
      .expect(409);

    expect(edited.body.message).toBe("A revoked API Key can't be changed.");
  });
});
