import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances, apiKeys, models } from '@/db/schemas';
import { authenticateWithApiKey, createApiKey } from '@tests/support/api-keys';
import { createIntegration } from '@tests/support/integrations';
import { insertModelGroup } from '@tests/support/model-groups';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('Model Allowances on a dashboard API Key (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let adaCookie: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('integrations, api_keys, model_groups, models'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await app.close();
  });

  async function insertModel(name: string): Promise<{ id: string; name: string }> {
    const [model] = await db
      .insert(models)
      .values({ userId: await workspaceOwnerId(app), name })
      .returning();
    return model;
  }

  function createAllowance(keyId: string, body: object) {
    return request(app.getHttpServer())
      .post(`/api/api-keys/${keyId}/allowances`)
      .set('Cookie', adaCookie)
      .send(body);
  }

  function updateAllowance(keyId: string, allowanceId: string, body: object) {
    return request(app.getHttpServer())
      .patch(`/api/api-keys/${keyId}/allowances/${allowanceId}`)
      .set('Cookie', adaCookie)
      .send(body);
  }

  function deleteAllowance(keyId: string, allowanceId: string) {
    return request(app.getHttpServer())
      .delete(`/api/api-keys/${keyId}/allowances/${allowanceId}`)
      .set('Cookie', adaCookie);
  }

  function listKeys() {
    return request(app.getHttpServer()).get('/api/api-keys').set('Cookie', adaCookie).expect(200);
  }

  it('creates a Model Allowance and returns it on the key summary', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });

    const created = await createAllowance(key.id, {
      label: 'Package A',
      modelIds: [model.id],
      spendLimit: 5,
      requestRate: 10,
      concurrencyLimit: 2,
      priority: 3,
    }).expect(201);

    expect(created.body).toEqual({
      id: expect.any(String),
      label: 'Package A',
      models: [{ id: model.id, name: 'smart' }],
      modelGroups: [],
      spendLimit: 5,
      spent: 0,
      requestRate: 10,
      concurrencyLimit: 2,
      priority: 3,
    });
    const list = await listKeys();
    expect(list.body).toHaveLength(1);
    expect(list.body[0].modelAllowances).toEqual([created.body]);
  });

  it('updates the label, Models and limits without moving spent', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id],
    });
    const created = await createAllowance(key.id, {
      label: 'Before',
      modelIds: [smart.id],
      spendLimit: 5,
    }).expect(201);
    await db
      .update(apiKeyAllowances)
      .set({ spent: 3.5 })
      .where(eq(apiKeyAllowances.id, created.body.id));

    const updated = await updateAllowance(key.id, created.body.id, {
      label: 'After',
      modelIds: [fast.id],
      spendLimit: 9,
      requestRate: 4,
      concurrencyLimit: null,
      priority: -1,
    }).expect(200);

    expect(updated.body).toEqual({
      id: created.body.id,
      label: 'After',
      models: [{ id: fast.id, name: 'fast' }],
      modelGroups: [],
      spendLimit: 9,
      spent: 3.5,
      requestRate: 4,
      concurrencyLimit: null,
      priority: -1,
    });
  });

  it('lowers and raises a Spend Limit', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });
    const created = await createAllowance(key.id, { modelIds: [model.id], spendLimit: 5 }).expect(
      201,
    );

    const lowered = await updateAllowance(key.id, created.body.id, { spendLimit: 1 }).expect(200);
    expect(lowered.body.spendLimit).toBe(1);
    const raised = await updateAllowance(key.id, created.body.id, { spendLimit: 20 }).expect(200);
    expect(raised.body.spendLimit).toBe(20);
  });

  it('starts a new Model Allowance at spent 0 even when the key has already spent', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });
    await db.update(apiKeys).set({ spent: 12.5 }).where(eq(apiKeys.id, key.id));

    const created = await createAllowance(key.id, { modelIds: [model.id] }).expect(201);

    expect(created.body.spent).toBe(0);
  });

  it('deletes a Model Allowance and removes its Models from the key in the same step', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id],
    });
    const created = await createAllowance(key.id, { modelIds: [smart.id] }).expect(201);

    await deleteAllowance(key.id, created.body.id).expect(204);

    const list = await listKeys();
    expect(list.body[0]).toMatchObject({
      allowedModels: [{ id: fast.id, name: 'fast' }],
      modelAllowances: [],
    });
    await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
      user: { allowedModelIds: [fast.id] },
    });
  });

  it('keeps its Model Allowances and spent when the key is rotated', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });
    const created = await createAllowance(key.id, {
      label: 'Package A',
      modelIds: [model.id],
      spendLimit: 5,
    }).expect(201);
    await db
      .update(apiKeyAllowances)
      .set({ spent: 4.25 })
      .where(eq(apiKeyAllowances.id, created.body.id));

    const rotated = await request(app.getHttpServer())
      .post(`/api/api-keys/${key.id}/rotate`)
      .set('Cookie', adaCookie)
      .expect(201);

    expect(rotated.body.modelAllowances).toEqual([{ ...created.body, spent: 4.25 }]);
  });

  it('shows a deleted Model as name null and keeps the restriction', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });
    await createAllowance(key.id, { modelIds: [model.id] }).expect(201);
    await db.delete(models).where(eq(models.id, model.id));

    const list = await listKeys();
    expect(list.body[0].modelAllowances).toEqual([
      expect.objectContaining({
        models: [{ id: model.id, name: null }],
        spent: 0,
      }),
    ]);
    expect(list.body[0].allowedModels).toEqual([{ id: model.id, name: null }]);
  });

  it('refuses a Model Allowance with no Models', async () => {
    const key = await createApiKey(app, adaCookie);

    await createAllowance(key.id, { modelIds: [] }).expect(400);
  });

  it('refuses an unknown Model', async () => {
    const key = await createApiKey(app, adaCookie);

    const created = await createAllowance(key.id, { modelIds: [UNKNOWN_ID] }).expect(400);

    expect(created.body.message).toBe('Unknown Model in modelIds');
  });

  it('refuses a Model when the key allows every Model (an empty allowed set)', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [] });

    const created = await createAllowance(key.id, { modelIds: [model.id] }).expect(400);

    expect(created.body.message).toBe(
      "A Model Allowance can only hold Models listed in the API Key's Allowed Models.",
    );
  });

  it('refuses a Model reachable only through an allowed Model Group', async () => {
    const model = await insertModel('smart');
    const groupId = await insertModelGroup(app, db, 'fast', [model.id]);
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelGroupIds: [groupId],
    });

    await createAllowance(key.id, { modelIds: [model.id] }).expect(400);
  });

  it('refuses a Model that is not explicitly allowed to the key', async () => {
    const smart = await insertModel('smart');
    const other = await insertModel('other');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [smart.id] });

    await createAllowance(key.id, { modelIds: [other.id] }).expect(400);
  });

  it('adds its Models to the Allowed Models when asked, appending only the missing ones', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const cheap = await insertModel('cheap');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [smart.id] });

    await createAllowance(key.id, {
      modelIds: [fast.id, smart.id, cheap.id],
      addToAllowedModels: true,
    }).expect(201);

    await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
      user: { allowedModelIds: [smart.id, fast.id, cheap.id] },
    });
  });

  it('swaps the Models of a Model Allowance in one update, keeping the removed ones allowed', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [smart.id] });
    const created = await createAllowance(key.id, { modelIds: [smart.id] }).expect(201);

    const updated = await updateAllowance(key.id, created.body.id, {
      modelIds: [fast.id],
      addToAllowedModels: true,
    }).expect(200);

    expect(updated.body.models).toEqual([{ id: fast.id, name: 'fast' }]);
    await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
      user: { allowedModelIds: [smart.id, fast.id] },
    });
  });

  it('adds its Models to a key that allows only Model Groups', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const groupId = await insertModelGroup(app, db, 'fast', [fast.id]);
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelGroupIds: [groupId],
    });

    await createAllowance(key.id, { modelIds: [smart.id], addToAllowedModels: true }).expect(201);

    await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
      user: { allowedModelIds: [smart.id], allowedModelGroupIds: [groupId] },
    });
  });

  it('refuses to add Models to a key that allows every Model, and changes nothing', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [] });

    await createAllowance(key.id, { modelIds: [model.id], addToAllowedModels: true }).expect(409);

    const list = await listKeys();
    expect(list.body[0]).toMatchObject({ allowedModels: [], modelAllowances: [] });
  });

  it('refuses a limit outside the key-level bounds', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });

    await createAllowance(key.id, { modelIds: [model.id], spendLimit: 100_000_000 }).expect(400);
    await createAllowance(key.id, { modelIds: [model.id], requestRate: 0 }).expect(400);
    await createAllowance(key.id, { modelIds: [model.id], concurrencyLimit: 0 }).expect(400);
  });

  it('lets several Model Allowances of the key hold the same Model', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id],
    });
    const pack = await createAllowance(key.id, { modelIds: [smart.id] }).expect(201);
    const bundle = await createAllowance(key.id, { modelIds: [fast.id] }).expect(201);

    const topUp = await createAllowance(key.id, { modelIds: [smart.id], priority: 1 }).expect(201);
    const widened = await updateAllowance(key.id, bundle.body.id, {
      modelIds: [smart.id, fast.id],
    }).expect(200);

    const list = await listKeys();
    expect(list.body[0].modelAllowances).toEqual([pack.body, widened.body, topUp.body]);
    expect(widened.body.models).toEqual([
      { id: smart.id, name: 'smart' },
      { id: fast.id, name: 'fast' },
    ]);
  });

  it('keeps a Model allowed to the key while another Model Allowance still holds it', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const cheap = await insertModel('cheap');
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id, cheap.id],
    });
    const bundle = await createAllowance(key.id, { modelIds: [smart.id, fast.id] }).expect(201);
    const pack = await createAllowance(key.id, { modelIds: [smart.id] }).expect(201);

    await deleteAllowance(key.id, bundle.body.id).expect(204);
    expect((await listKeys()).body[0].allowedModels).toEqual([
      { id: smart.id, name: 'smart' },
      { id: cheap.id, name: 'cheap' },
    ]);
    await deleteAllowance(key.id, pack.body.id).expect(204);
    expect((await listKeys()).body[0].allowedModels).toEqual([{ id: cheap.id, name: 'cheap' }]);
  });

  describe('targeting Model Groups', () => {
    const HELD_GROUP_REMOVED =
      "A Model Group held by a Model Allowance can't be removed from the API Key's Allowed Model Groups.";

    async function keyAllowingGroup() {
      const model = await insertModel('smart');
      const groupId = await insertModelGroup(app, db, 'frontier', [model.id]);
      const key = await createApiKey(app, adaCookie, {
        name: 'CI',
        allowedModelGroupIds: [groupId],
      });
      return { model, groupId, key };
    }

    it('creates a Model Allowance over a Model Group, alone or beside Models', async () => {
      const fast = await insertModel('fast');
      const frontier = await insertModelGroup(app, db, 'frontier', []);
      const budget = await insertModelGroup(app, db, 'budget', []);
      const key = await createApiKey(app, adaCookie, {
        name: 'CI',
        allowedModelIds: [fast.id],
        allowedModelGroupIds: [frontier, budget],
      });

      const groupOnly = await createAllowance(key.id, {
        label: 'Bundle',
        modelGroupIds: [frontier],
        spendLimit: 5,
      }).expect(201);
      const both = await createAllowance(key.id, {
        modelIds: [fast.id],
        modelGroupIds: [budget],
      }).expect(201);

      expect(groupOnly.body).toEqual({
        id: expect.any(String),
        label: 'Bundle',
        models: [],
        modelGroups: [{ id: frontier, name: 'frontier group' }],
        spendLimit: 5,
        spent: 0,
        requestRate: null,
        concurrencyLimit: null,
        priority: null,
      });
      expect(both.body).toMatchObject({
        models: [{ id: fast.id, name: 'fast' }],
        modelGroups: [{ id: budget, name: 'budget group' }],
      });
      const list = await listKeys();
      expect(list.body[0].modelAllowances).toEqual([groupOnly.body, both.body]);
    });

    it('refuses a Model Allowance with neither Models nor Model Groups', async () => {
      const { key } = await keyAllowingGroup();

      await createAllowance(key.id, { modelIds: [], modelGroupIds: [] }).expect(400);
    });

    it('refuses an unknown Model Group', async () => {
      const { key } = await keyAllowingGroup();

      const created = await createAllowance(key.id, { modelGroupIds: [UNKNOWN_ID] }).expect(400);

      expect(created.body.message).toBe('Unknown Model Group in modelGroupIds');
    });

    it("refuses a Model Group that is not in the key's Allowed Model Groups", async () => {
      const model = await insertModel('smart');
      const groupId = await insertModelGroup(app, db, 'frontier', [model.id]);
      const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });

      const created = await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(400);

      expect(created.body.message).toBe(
        "A Model Allowance can only hold Model Groups listed in the API Key's Allowed Model Groups.",
      );
    });

    it('adds its Model Groups to the Allowed Model Groups when asked', async () => {
      const smart = await insertModel('smart');
      const groupId = await insertModelGroup(app, db, 'frontier', []);
      const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [smart.id] });

      await createAllowance(key.id, {
        modelGroupIds: [groupId],
        addToAllowedModels: true,
      }).expect(201);

      await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
        user: { allowedModelIds: [smart.id], allowedModelGroupIds: [groupId] },
      });
    });

    it('refuses to add Model Groups to a key that allows every Model', async () => {
      const groupId = await insertModelGroup(app, db, 'frontier', []);
      const key = await createApiKey(app, adaCookie, { name: 'CI' });

      await createAllowance(key.id, {
        modelGroupIds: [groupId],
        addToAllowedModels: true,
      }).expect(409);
    });

    it('refuses an update that leaves neither Models nor Model Groups', async () => {
      const { model, groupId, key } = await keyAllowingGroup();
      await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(201);
      const other = await createAllowance(key.id, {
        modelIds: [model.id],
        addToAllowedModels: true,
      }).expect(201);

      await updateAllowance(key.id, other.body.id, { modelIds: [] }).expect(400);
      const emptied = await updateAllowance(key.id, other.body.id, {
        modelIds: [],
        modelGroupIds: [],
      }).expect(400);

      expect(emptied.body.message).toBe(
        'A Model Allowance needs at least one Model or Model Group.',
      );
    });

    it('lets two Model Allowances hold one Model Group, keeping it allowed until both are deleted', async () => {
      const { model, groupId, key } = await keyAllowingGroup();
      await request(app.getHttpServer())
        .patch(`/api/api-keys/${key.id}`)
        .set('Cookie', adaCookie)
        .send({ allowedModelIds: [model.id] })
        .expect(200);
      const bundle = await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(201);
      const topUp = await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(201);

      await deleteAllowance(key.id, bundle.body.id).expect(204);
      await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
        user: { allowedModelGroupIds: [groupId] },
      });
      await deleteAllowance(key.id, topUp.body.id).expect(204);
      await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
        user: { allowedModelIds: [model.id], allowedModelGroupIds: [] },
      });
    });

    it('deletes a Model Allowance and removes its Model Groups from the key', async () => {
      const { model, groupId, key } = await keyAllowingGroup();
      await request(app.getHttpServer())
        .patch(`/api/api-keys/${key.id}`)
        .set('Cookie', adaCookie)
        .send({ allowedModelIds: [model.id] })
        .expect(200);
      const created = await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(201);

      await deleteAllowance(key.id, created.body.id).expect(204);

      await expect(authenticateWithApiKey(app, key.key)).resolves.toMatchObject({
        user: { allowedModelIds: [model.id], allowedModelGroupIds: [] },
      });
    });

    it("refuses removing a Model Group from the key's allowed groups while a Model Allowance holds it", async () => {
      const { groupId, key } = await keyAllowingGroup();
      await createAllowance(key.id, { modelGroupIds: [groupId] }).expect(201);

      const edited = await request(app.getHttpServer())
        .patch(`/api/api-keys/${key.id}`)
        .set('Cookie', adaCookie)
        .send({ allowedModelGroupIds: [] })
        .expect(400);

      expect(edited.body.message).toBe(HELD_GROUP_REMOVED);
    });
  });

  it('refuses more than 20 Model Allowances on a key', async () => {
    const keyModels = await Promise.all(
      Array.from({ length: 21 }, (_, index) => insertModel(`model-${index}`)),
    );
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: keyModels.map((model) => model.id),
    });
    for (const model of keyModels.slice(0, 20)) {
      await createAllowance(key.id, { modelIds: [model.id] }).expect(201);
    }

    const created = await createAllowance(key.id, { modelIds: [keyModels[20].id] }).expect(400);

    expect(created.body.message).toBe('An API Key can have at most 20 Model Allowances.');
  });

  it('refuses to create, change or delete a Model Allowance on a revoked key', async () => {
    const smart = await insertModel('smart');
    const fast = await insertModel('fast');
    const key = await createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smart.id, fast.id],
    });
    const created = await createAllowance(key.id, { modelIds: [smart.id] }).expect(201);
    await request(app.getHttpServer())
      .post(`/api/api-keys/${key.id}/revoke`)
      .set('Cookie', adaCookie)
      .expect(204);

    const create = await createAllowance(key.id, { modelIds: [fast.id] }).expect(409);
    const update = await updateAllowance(key.id, created.body.id, {
      spendLimit: 1,
    }).expect(409);
    const remove = await deleteAllowance(key.id, created.body.id).expect(409);

    expect(create.body.message).toBe("A revoked API Key can't be changed.");
    expect(update.body.message).toBe("A revoked API Key can't be changed.");
    expect(remove.body.message).toBe("A revoked API Key can't be changed.");
  });

  it("refuses to manage an Integration's key from the dashboard", async () => {
    const model = await insertModel('smart');
    const integration = await createIntegration(app, adaCookie, { name: 'Acme SaaS' });
    const issued = await request(app.getHttpServer())
      .post('/integration/v1/keys')
      .set('Authorization', `Bearer ${integration.secret}`)
      .send({ customerId: 'cus_1', allowedModelIds: [model.id] })
      .expect(201);

    const created = await createAllowance(issued.body.apiKey.id, {
      modelIds: [model.id],
    }).expect(409);

    expect(created.body.message).toBe(
      "An Integration's API Key is managed by its Integration; it can only be revoked here.",
    );
  });

  it('answers 404 for a key or a Model Allowance that does not exist', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });

    await createAllowance(UNKNOWN_ID, { modelIds: [model.id] }).expect(404);
    await updateAllowance(key.id, UNKNOWN_ID, { spendLimit: 1 }).expect(404);
    await deleteAllowance(key.id, UNKNOWN_ID).expect(404);
  });

  it('refuses an update that changes nothing', async () => {
    const model = await insertModel('smart');
    const key = await createApiKey(app, adaCookie, { name: 'CI', allowedModelIds: [model.id] });
    const created = await createAllowance(key.id, { modelIds: [model.id] }).expect(201);

    await updateAllowance(key.id, created.body.id, {}).expect(400);
    await updateAllowance(key.id, created.body.id, { addToAllowedModels: true }).expect(400);
  });
});
