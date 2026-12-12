import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { vi } from 'vitest';
import type { Database } from '@/db/schemas/relations';
import { apiKeys, models } from '@/db/schemas';
import { authenticateWithApiKey, createApiKey } from '@tests/support/api-keys';
import type { ControlPlaneClient } from '@tests/support/control-plane-client';
import { createIntegration } from '@tests/support/integrations';
import { insertModelGroup } from '@tests/support/model-groups';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const NEXT_YEAR = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const SNAPSHOT_NOTICE_TIMEOUT_MS = 5_000;

const eventually = (assertion: () => Promise<unknown>): Promise<unknown> =>
  vi.waitFor(assertion, { timeout: SNAPSHOT_NOTICE_TIMEOUT_MS });

export interface ControlPlaneTransport {
  name: string;
  connect(
    app: NestNodeApplication,
  ): Promise<{ client: ControlPlaneClient; close: () => Promise<void> }>;
}

export function describeKeyScenarios(transport: ControlPlaneTransport): void {
  describe(`Control plane API Keys over ${transport.name} (e2e)`, () => {
    let app: NestNodeApplication;
    let db: Database;
    let client: ControlPlaneClient;
    let closeClient: () => Promise<void>;
    let adaCookie: string;
    let acme: { id: string; secret: string };

    beforeAll(async () => {
      ({ app, db } = await createTestApp());
      ({ client, close: closeClient } = await transport.connect(app));
    });

    beforeEach(async () => {
      await truncateTables(app, sql.raw('integrations, api_keys, models, model_groups'));
      await deleteAllUsers(app);
      adaCookie = await setUpFirstUser(app, ADA);
      acme = await createIntegration(app, adaCookie, { name: 'Acme SaaS' });
    });

    afterAll(async () => {
      await closeClient();
      await app.close();
    });

    async function grantIntegrationDirectUpstreamAccess(): Promise<void> {
      await request(app.getHttpServer())
        .patch(`/api/integrations/${acme.id}`)
        .set('Cookie', adaCookie)
        .send({ directUpstreamAccess: true })
        .expect(200);
    }

    async function issueKey(customerId: string, settings: object = {}) {
      const created = await client.createKey(acme.secret, {
        customerId,
        ...settings,
      });
      if (!created.ok) throw new Error(`createKey failed with ${created.code}`);
      return created.body;
    }

    describe('authentication', () => {
      it('refuses a call without an Integration Secret', async () => {
        await expect(client.createKey(undefined, { customerId: 'cus_1' })).resolves.toEqual({
          ok: false,
          code: 'UNAUTHENTICATED',
        });
      });

      it('refuses a wrong Integration Secret', async () => {
        const wrongSecret = `${acme.secret.slice(0, -4)}xxxx`;

        await expect(client.createKey(wrongSecret, { customerId: 'cus_1' })).resolves.toEqual({
          ok: false,
          code: 'UNAUTHENTICATED',
        });
      });

      it('refuses a secret rotated away, and accepts its replacement', async () => {
        const rotated = await request(app.getHttpServer())
          .post(`/api/integrations/${acme.id}/rotate`)
          .set('Cookie', adaCookie)
          .expect(201);

        await expect(client.listKeys(acme.secret)).resolves.toEqual({
          ok: false,
          code: 'UNAUTHENTICATED',
        });
        await expect(client.listKeys(rotated.body.secret)).resolves.toMatchObject({ ok: true });
      });

      it('refuses the secret of a disabled Integration', async () => {
        await request(app.getHttpServer())
          .post(`/api/integrations/${acme.id}/disable`)
          .set('Cookie', adaCookie)
          .expect(204);

        await expect(client.listKeys(acme.secret)).resolves.toEqual({
          ok: false,
          code: 'UNAUTHENTICATED',
        });
      });

      it('refuses an API Key in place of the Integration Secret', async () => {
        const operatorKey = await createApiKey(app, adaCookie);

        await expect(client.listKeys(operatorKey.key)).resolves.toEqual({
          ok: false,
          code: 'UNAUTHENTICATED',
        });
      });
    });

    describe('creating a key', () => {
      it('issues a key to a Customer with its settings, returning the whole key only then', async () => {
        const [model] = await db
          .insert(models)
          .values({ userId: await workspaceOwnerId(app), name: 'smart' })
          .returning();

        const created = await client.createKey(acme.secret, {
          customerId: 'cus_42',
          name: 'Production',
          expiresAt: NEXT_YEAR,
          allowedModelIds: [model.id],
          spendLimit: 25.5,
          requestRate: 60,
          concurrencyLimit: 4,
        });
        if (!created.ok) throw new Error(`createKey failed with ${created.code}`);
        const fetched = await client.getKey(acme.secret, created.body.apiKey.id);

        expect(created.body.key).toMatch(/^rlm_[0-9a-f]{16}_\S+$/);
        expect(created.body.apiKey).toEqual({
          id: expect.any(String),
          keyId: created.body.key.split('_')[1],
          name: 'Production',
          customerId: 'cus_42',
          createdAt: expect.any(String),
          expiresAt: NEXT_YEAR,
          allowedModelIds: [model.id],
          directUpstreamAccess: false,
          spendLimit: 25.5,
          spendLimitMode: 'cap',
          spent: 0,
          requestRate: 60,
          concurrencyLimit: 4,
          modelAllowances: [],
        });
        expect(fetched).toEqual({ ok: true, body: created.body.apiKey });
        await eventually(() =>
          expect(authenticateWithApiKey(app, created.body.key)).resolves.toMatchObject({
            user: { apiKeyId: created.body.apiKey.id },
          }),
        );
      });

      it('names a key after its Customer when no name is given, with no limits', async () => {
        const issued = await issueKey('cus_7');

        expect(issued.apiKey).toMatchObject({
          name: 'cus_7',
          allowedModelIds: [],
          spent: 0,
        });
        expect(issued.apiKey).not.toHaveProperty('spendLimit');
        expect(issued.apiKey).not.toHaveProperty('requestRate');
        expect(issued.apiKey).not.toHaveProperty('concurrencyLimit');
        expect(issued.apiKey).not.toHaveProperty('expiresAt');
      });

      it('refuses a key without a Customer id', async () => {
        await expect(client.createKey(acme.secret, { name: 'Orphan' })).resolves.toEqual({
          ok: false,
          code: 'INVALID_ARGUMENT',
        });
      });

      it("refuses allowed Models outside the Integration's, and accepts those within", async () => {
        const ownerId = await workspaceOwnerId(app);
        const [sold, kept] = await db
          .insert(models)
          .values([
            { userId: ownerId, name: 'sold' },
            { userId: ownerId, name: 'kept' },
          ])
          .returning();
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [sold.id] })
          .expect(200);

        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            allowedModelIds: [kept.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            allowedModelIds: [sold.id],
          }),
        ).resolves.toMatchObject({ ok: true });
      });

      it("counts the Models in the Integration's allowed Model Groups as within its Models", async () => {
        const ownerId = await workspaceOwnerId(app);
        const [grouped, listed, outside] = await db
          .insert(models)
          .values([
            { userId: ownerId, name: 'grouped' },
            { userId: ownerId, name: 'listed' },
            { userId: ownerId, name: 'outside' },
          ])
          .returning();
        const fastGroupId = await insertModelGroup(app, db, 'fast', [grouped.id]);
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({
            allowedModelIds: [listed.id],
            allowedModelGroupIds: [fastGroupId],
          })
          .expect(200);

        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            allowedModelIds: [outside.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            allowedModelIds: [grouped.id, listed.id],
          }),
        ).resolves.toMatchObject({ ok: true });
      });
    });

    describe('Direct Upstream Access', () => {
      it("refuses it to a key while the Integration doesn't have it", async () => {
        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            directUpstreamAccess: true,
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        const issued = await issueKey('cus_1');
        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, {
            directUpstreamAccess: true,
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it('grants it to a key once the Integration has it, and withdraws it again', async () => {
        await grantIntegrationDirectUpstreamAccess();

        const issued = await issueKey('cus_1', { directUpstreamAccess: true });
        const withdrawn = await client.updateKey(acme.secret, issued.apiKey.id, {
          directUpstreamAccess: false,
        });

        expect(issued.apiKey.directUpstreamAccess).toBe(true);
        expect(withdrawn).toMatchObject({
          ok: true,
          body: { directUpstreamAccess: false },
        });
      });
    });

    describe('Spend Limit mode', () => {
      it('defaults to cap when a key is created', async () => {
        const issued = await issueKey('cus_1');

        expect(issued.apiKey.spendLimitMode).toBe('cap');
      });

      it('accepts fallback on create and update, and returns it when read', async () => {
        const created = await issueKey('cus_1', { spendLimitMode: 'fallback' });
        const other = await issueKey('cus_2');
        const updated = await client.updateKey(acme.secret, other.apiKey.id, {
          spendLimitMode: 'fallback',
        });

        expect(created.apiKey.spendLimitMode).toBe('fallback');
        expect(updated).toMatchObject({
          ok: true,
          body: { spendLimitMode: 'fallback' },
        });
        await expect(client.getKey(acme.secret, other.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: { spendLimitMode: 'fallback' },
        });
        await expect(client.listKeys(acme.secret, { customerId: 'cus_2' })).resolves.toMatchObject({
          ok: true,
          body: { keys: [{ spendLimitMode: 'fallback' }] },
        });
      });

      it('rejects a mode it does not know on create and update', async () => {
        const issued = await issueKey('cus_1');

        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_2',
            spendLimitMode: 'invalid',
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, {
            spendLimitMode: 'invalid',
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });
    });

    describe('updating a key', () => {
      it('changes the settings sent and clears those sent as null', async () => {
        const [model] = await db
          .insert(models)
          .values({ userId: await workspaceOwnerId(app), name: 'smart' })
          .returning();
        const issued = await issueKey('cus_1', {
          spendLimit: 10,
          requestRate: 5,
          concurrencyLimit: 2,
          expiresAt: NEXT_YEAR,
        });

        const updated = await client.updateKey(acme.secret, issued.apiKey.id, {
          name: 'Renamed',
          allowedModelIds: [model.id],
          spendLimit: 20,
          requestRate: null,
          concurrencyLimit: 6,
          expiresAt: null,
        });

        expect(updated).toEqual({
          ok: true,
          body: {
            ...issued.apiKey,
            name: 'Renamed',
            allowedModelIds: [model.id],
            spendLimit: 20,
            requestRate: undefined,
            concurrencyLimit: 6,
            expiresAt: undefined,
          },
        });
      });

      it('never changes the Customer id', async () => {
        const issued = await issueKey('cus_1');

        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, {
            name: 'Moved',
            customerId: 'cus_2',
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          body: { customerId: 'cus_1' },
        });
      });

      it("refuses allowed Models outside the Integration's", async () => {
        const ownerId = await workspaceOwnerId(app);
        const [sold, kept] = await db
          .insert(models)
          .values([
            { userId: ownerId, name: 'sold' },
            { userId: ownerId, name: 'kept' },
          ])
          .returning();
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [sold.id] })
          .expect(200);
        const issued = await issueKey('cus_1');

        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, {
            allowedModelIds: [kept.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });
    });

    describe('rotating and revoking a key', () => {
      it('rotates a key: the new key signs in, the old one no longer does', async () => {
        const issued = await issueKey('cus_1');

        const rotated = await client.rotateKey(acme.secret, issued.apiKey.id);
        if (!rotated.ok) throw new Error(`rotateKey failed with ${rotated.code}`);

        expect(rotated.body.apiKey).toMatchObject({
          id: issued.apiKey.id,
          customerId: 'cus_1',
        });
        expect(rotated.body.key).not.toBe(issued.key);
        await eventually(() =>
          expect(authenticateWithApiKey(app, rotated.body.key)).resolves.toMatchObject({
            user: { apiKeyId: issued.apiKey.id },
          }),
        );
        await eventually(() => expect(authenticateWithApiKey(app, issued.key)).rejects.toThrow());
      });

      it('revokes a key for good: it stops signing in and can no longer change', async () => {
        const issued = await issueKey('cus_1');

        const revoked = await client.revokeKey(acme.secret, issued.apiKey.id);

        expect(revoked).toMatchObject({
          ok: true,
          body: { revokedAt: expect.any(String) },
        });
        await eventually(() => expect(authenticateWithApiKey(app, issued.key)).rejects.toThrow());
        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, { name: 'Back' }),
        ).resolves.toEqual({ ok: false, code: 'FAILED_PRECONDITION' });
        await expect(client.rotateKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: false,
          code: 'FAILED_PRECONDITION',
        });
      });
    });

    describe('listing keys', () => {
      it("lists one Customer's keys, newest first, page by page", async () => {
        const first = await issueKey('cus_1', { name: 'first' });
        await issueKey('cus_2', { name: 'other customer' });
        const second = await issueKey('cus_1', { name: 'second' });
        const third = await issueKey('cus_1', { name: 'third' });

        const firstPage = await client.listKeys(acme.secret, {
          customerId: 'cus_1',
          pageSize: 2,
        });
        if (!firstPage.ok) throw new Error(`listKeys failed with ${firstPage.code}`);
        const lastPage = await client.listKeys(acme.secret, {
          customerId: 'cus_1',
          pageSize: 2,
          pageToken: firstPage.body.nextPageToken,
        });

        expect(firstPage.body.keys.map((key) => key.id)).toEqual([
          third.apiKey.id,
          second.apiKey.id,
        ]);
        expect(lastPage).toEqual({ ok: true, body: { keys: [first.apiKey] } });
      });
    });

    describe('Model Allowances', () => {
      async function modelsOf(count: number) {
        const ownerId = await workspaceOwnerId(app);
        return db
          .insert(models)
          .values(
            Array.from({ length: count }, () => ({
              userId: ownerId,
              name: `model-${crypto.randomUUID()}`,
            })),
          )
          .returning();
      }

      async function keyWithModels(count = 2) {
        const inserted = await modelsOf(count);
        const issued = await issueKey('cus_1', {
          allowedModelIds: inserted.map((model) => model.id),
        });
        return { issued, inserted };
      }

      it('creates one under a key and returns it on the key', async () => {
        const {
          issued,
          inserted: [model],
        } = await keyWithModels();

        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          label: 'Frontier',
          modelIds: [model.id],
          spendLimit: 25,
          requestRate: 60,
          concurrencyLimit: 4,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        expect(created.body).toEqual({
          id: expect.any(String),
          label: 'Frontier',
          modelIds: [model.id],
          modelGroupIds: [],
          spendLimit: 25,
          spent: 0,
          requestRate: 60,
          concurrencyLimit: 4,
        });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: true,
          body: { ...issued.apiKey, modelAllowances: [created.body] },
        });
      });

      it('creates a key with its Model Allowances in one call', async () => {
        const [first, second] = await modelsOf(2);

        const created = await client.createKey(acme.secret, {
          customerId: 'cus_1',
          allowedModelIds: [first.id, second.id],
          modelAllowances: [
            { label: 'Package', modelIds: [first.id], spendLimit: 10 },
            { label: 'Bundle', modelIds: [first.id, second.id], priority: 0 },
          ],
        });
        if (!created.ok) throw new Error(`createKey failed with ${created.code}`);

        expect(created.body.apiKey.modelAllowances).toEqual(
          expect.arrayContaining([
            {
              id: expect.any(String),
              label: 'Package',
              modelIds: [first.id],
              modelGroupIds: [],
              spendLimit: 10,
              spent: 0,
            },
            {
              id: expect.any(String),
              label: 'Bundle',
              modelIds: [first.id, second.id],
              modelGroupIds: [],
              spent: 0,
              priority: 0,
            },
          ]),
        );
        await expect(client.getKey(acme.secret, created.body.apiKey.id)).resolves.toEqual({
          ok: true,
          body: created.body.apiKey,
        });
      });

      it('changes only the fields sent, and a top-up sets an absolute limit', async () => {
        const {
          issued,
          inserted: [model],
        } = await keyWithModels();
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          label: 'Before',
          modelIds: [model.id],
          spendLimit: 10,
          requestRate: 5,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        const updated = await client.updateModelAllowance(
          acme.secret,
          issued.apiKey.id,
          created.body.id,
          { label: 'After', spendLimit: 25 },
        );

        expect(updated).toEqual({
          ok: true,
          body: {
            ...created.body,
            label: 'After',
            spendLimit: 25,
          },
        });
        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, created.body.id, {}),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it('removes its Models from the key when deleted', async () => {
        const { issued, inserted } = await keyWithModels();
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [inserted[0].id],
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, created.body.id),
        ).resolves.toMatchObject({ ok: true });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: { allowedModelIds: [inserted[1].id], modelAllowances: [] },
        });
      });

      it("refuses Models outside the Integration's ceiling", async () => {
        const [sold, outside] = await modelsOf(2);
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [sold.id, outside.id] })
          .expect(200);
        const issued = await issueKey('cus_1', {
          allowedModelIds: [sold.id, outside.id],
        });
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [sold.id] })
          .expect(200);

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [outside.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [sold.id],
          }),
        ).resolves.toMatchObject({ ok: true });
      });

      it('refuses every change to a revoked key', async () => {
        const {
          issued,
          inserted: [model],
        } = await keyWithModels();
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [model.id],
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);
        await client.revokeKey(acme.secret, issued.apiKey.id);
        const refused = { ok: false, code: 'FAILED_PRECONDITION' };

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [model.id],
          }),
        ).resolves.toEqual(refused);
        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, created.body.id, {
            spendLimit: 5,
          }),
        ).resolves.toEqual(refused);
        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, created.body.id),
        ).resolves.toEqual(refused);
      });

      it("answers NOT_FOUND for another Integration's key or Model Allowance", async () => {
        const globex = await createIntegration(app, adaCookie, {
          name: 'Globex',
        });
        const [model] = await modelsOf(1);
        const theirs = await client.createKey(globex.secret, {
          customerId: 'cus_1',
          allowedModelIds: [model.id],
        });
        if (!theirs.ok) throw new Error(`createKey failed with ${theirs.code}`);
        const theirAllowance = await client.createModelAllowance(
          globex.secret,
          theirs.body.apiKey.id,
          { modelIds: [model.id] },
        );
        if (!theirAllowance.ok) {
          throw new Error(`createModelAllowance failed with ${theirAllowance.code}`);
        }
        const { issued } = await keyWithModels(1);
        const notFound = { ok: false, code: 'NOT_FOUND' };

        await expect(
          client.createModelAllowance(acme.secret, theirs.body.apiKey.id, {
            modelIds: [model.id],
          }),
        ).resolves.toEqual(notFound);
        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, theirAllowance.body.id, {
            spendLimit: 5,
          }),
        ).resolves.toEqual(notFound);
        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, theirAllowance.body.id),
        ).resolves.toEqual(notFound);
        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, UNKNOWN_ID),
        ).resolves.toEqual(notFound);
        await expect(
          client.createModelAllowance(acme.secret, UNKNOWN_ID, {
            modelIds: [model.id],
          }),
        ).resolves.toEqual(notFound);
      });

      it('lets Model Allowances hold the same Model, each with its own priority', async () => {
        const {
          issued,
          inserted: [model],
        } = await keyWithModels(1);
        const pack = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          label: 'Pack',
          modelIds: [model.id],
          priority: 2,
        });
        if (!pack.ok) throw new Error(`createModelAllowance failed with ${pack.code}`);
        const topUp = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          label: 'Top-up',
          modelIds: [model.id],
          priority: 0,
        });
        if (!topUp.ok) throw new Error(`createModelAllowance failed with ${topUp.code}`);

        const cleared = await client.updateModelAllowance(
          acme.secret,
          issued.apiKey.id,
          pack.body.id,
          {
            priority: null,
          },
        );

        expect(pack.body).toMatchObject({ label: 'Pack', priority: 2 });
        expect(topUp.body).toMatchObject({ label: 'Top-up', priority: 0 });
        expect(cleared).toEqual({
          ok: true,
          body: {
            id: pack.body.id,
            label: 'Pack',
            modelIds: [model.id],
            modelGroupIds: [],
            spent: 0,
          },
        });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: { modelAllowances: [cleared.ok && cleared.body, topUp.body] },
        });
      });

      it('keeps a Model allowed to the key while another Model Allowance still holds it', async () => {
        const { issued, inserted } = await keyWithModels(3);
        const [smart, fast, cheap] = inserted.map((model) => model.id);
        const bundle = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [smart, fast],
        });
        if (!bundle.ok) throw new Error(`createModelAllowance failed with ${bundle.code}`);
        const pack = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [smart],
        });
        if (!pack.ok) throw new Error(`createModelAllowance failed with ${pack.code}`);

        await client.deleteModelAllowance(acme.secret, issued.apiKey.id, bundle.body.id);
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          body: { allowedModelIds: [smart, cheap] },
        });
        await client.deleteModelAllowance(acme.secret, issued.apiKey.id, pack.body.id);
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          body: { allowedModelIds: [cheap] },
        });
      });

      it("refuses removing a Model a Model Allowance holds from the key's allowed Models", async () => {
        const { issued, inserted } = await keyWithModels(2);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [inserted[0].id],
          }),
        ).resolves.toMatchObject({ ok: true });

        await expect(
          client.updateKey(acme.secret, issued.apiKey.id, {
            allowedModelIds: [inserted[1].id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: {
            allowedModelIds: [inserted[0].id, inserted[1].id],
            modelAllowances: [expect.objectContaining({ modelIds: [inserted[0].id] })],
          },
        });
      });

      it('answers NOT_FOUND for a malformed Model Allowance id', async () => {
        const { issued } = await keyWithModels(1);
        const notFound = { ok: false, code: 'NOT_FOUND' };

        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, 'not-a-uuid', {
            spendLimit: 5,
          }),
        ).resolves.toEqual(notFound);
        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, 'not-a-uuid'),
        ).resolves.toEqual(notFound);
      });

      it('refuses a twenty-first Model Allowance', async () => {
        const inserted = await modelsOf(21);
        const allowedModelIds = inserted.map((model) => model.id);
        const created = await client.createKey(acme.secret, {
          customerId: 'cus_1',
          allowedModelIds,
          modelAllowances: allowedModelIds.slice(0, 20).map((modelId) => ({ modelIds: [modelId] })),
        });
        if (!created.ok) throw new Error(`createKey failed with ${created.code}`);

        expect(created.body.apiKey.modelAllowances).toHaveLength(20);
        await expect(
          client.createModelAllowance(acme.secret, created.body.apiKey.id, {
            modelIds: [allowedModelIds[20]],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_2',
            allowedModelIds,
            modelAllowances: allowedModelIds.map((modelId) => ({
              modelIds: [modelId],
            })),
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it('refuses a Model the key only reaches through a group or its empty allowed set', async () => {
        const [model] = await modelsOf(1);
        const groupId = await insertModelGroup(app, db, 'fast', [model.id]);
        const emptyKey = await issueKey('cus_1');
        const groupedKey = await issueKey('cus_2');
        await db
          .update(apiKeys)
          .set({ allowedModelGroupIds: [groupId] })
          .where(eq(apiKeys.id, groupedKey.apiKey.id));

        await expect(
          client.createModelAllowance(acme.secret, emptyKey.apiKey.id, {
            modelIds: [model.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(
          client.createModelAllowance(acme.secret, groupedKey.apiKey.id, {
            modelIds: [model.id],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it('refuses Models that do not exist and limits outside their bounds', async () => {
        const {
          issued,
          inserted: [model],
        } = await keyWithModels();
        const invalid = { ok: false, code: 'INVALID_ARGUMENT' };

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [UNKNOWN_ID],
          }),
        ).resolves.toEqual(invalid);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [],
          }),
        ).resolves.toEqual(invalid);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [model.id],
            spendLimit: -1,
          }),
        ).resolves.toEqual(invalid);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [model.id],
            requestRate: 0,
          }),
        ).resolves.toEqual(invalid);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [model.id],
            concurrencyLimit: 0,
          }),
        ).resolves.toEqual(invalid);
      });

      it('adds its Models to the Allowed Models when asked, appending only the missing ones', async () => {
        const [listed, first, second] = await modelsOf(3);
        const issued = await issueKey('cus_1', {
          allowedModelIds: [listed.id],
        });

        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [first.id, listed.id, second.id],
          addToAllowedModels: true,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: {
            allowedModelIds: [listed.id, first.id, second.id],
            modelAllowances: [created.body],
          },
        });
      });

      it('swaps the Models of a Model Allowance in one update, keeping the removed ones', async () => {
        const [before, after] = await modelsOf(2);
        const issued = await issueKey('cus_1', {
          allowedModelIds: [before.id],
        });
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [before.id],
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        const updated = await client.updateModelAllowance(
          acme.secret,
          issued.apiKey.id,
          created.body.id,
          { modelIds: [after.id], addToAllowedModels: true },
        );

        expect(updated).toEqual({
          ok: true,
          body: { ...created.body, modelIds: [after.id] },
        });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toMatchObject({
          ok: true,
          body: { allowedModelIds: [before.id, after.id] },
        });
      });

      it('refuses to add Models to a key that allows every Model, and changes nothing', async () => {
        const [model] = await modelsOf(1);
        const issued = await issueKey('cus_1');

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [model.id],
            addToAllowedModels: true,
          }),
        ).resolves.toEqual({ ok: false, code: 'FAILED_PRECONDITION' });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: true,
          body: issued.apiKey,
        });
      });

      it("refuses to add a Model outside the Integration's ceiling, and changes nothing", async () => {
        const [sold, outside] = await modelsOf(2);
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [sold.id] })
          .expect(200);
        const issued = await issueKey('cus_1', { allowedModelIds: [sold.id] });

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelIds: [outside.id],
            addToAllowedModels: true,
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: true,
          body: issued.apiKey,
        });
      });
    });

    describe('Model Allowances over Model Groups', () => {
      async function groupedModel() {
        const [model] = await db
          .insert(models)
          .values({ userId: await workspaceOwnerId(app), name: `model-${crypto.randomUUID()}` })
          .returning();
        const groupId = await insertModelGroup(app, db, 'frontier', [model.id]);
        return { model, groupId };
      }

      it('creates one over a Model Group, adding the group to the key when asked', async () => {
        const { model, groupId } = await groupedModel();
        const issued = await issueKey('cus_1', { allowedModelIds: [model.id] });

        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          label: 'Bundle',
          modelGroupIds: [groupId],
          spendLimit: 10,
          addToAllowedModels: true,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        expect(created.body).toEqual({
          id: expect.any(String),
          label: 'Bundle',
          modelIds: [],
          modelGroupIds: [groupId],
          spendLimit: 10,
          spent: 0,
        });
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: true,
          body: { ...issued.apiKey, modelAllowances: [created.body] },
        });
        await eventually(() =>
          expect(authenticateWithApiKey(app, issued.key)).resolves.toMatchObject({
            user: {
              allowedModelIds: [model.id],
              allowedModelGroupIds: [groupId],
            },
          }),
        );
      });

      it('creates a key with a Model Allowance over a Model Group, allowing the group to the key', async () => {
        const { model, groupId } = await groupedModel();

        const created = await client.createKey(acme.secret, {
          customerId: 'cus_1',
          allowedModelIds: [model.id],
          modelAllowances: [{ label: 'Bundle', modelGroupIds: [groupId], spendLimit: 10 }],
        });
        if (!created.ok) throw new Error(`createKey failed with ${created.code}`);

        expect(created.body.apiKey.modelAllowances).toEqual([
          {
            id: expect.any(String),
            label: 'Bundle',
            modelIds: [],
            modelGroupIds: [groupId],
            spendLimit: 10,
            spent: 0,
          },
        ]);
        await eventually(() =>
          expect(authenticateWithApiKey(app, created.body.key)).resolves.toMatchObject({
            user: { allowedModelIds: [model.id], allowedModelGroupIds: [groupId] },
          }),
        );
      });

      it('refuses a key created with a Model Group allowance outside the ceiling, or allowing every Model', async () => {
        const { model, groupId } = await groupedModel();
        const otherGroupId = await insertModelGroup(app, db, 'budget', []);

        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            modelAllowances: [{ modelGroupIds: [groupId] }],
          }),
        ).resolves.toEqual({ ok: false, code: 'FAILED_PRECONDITION' });
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({ allowedModelIds: [model.id], allowedModelGroupIds: [otherGroupId] })
          .expect(200);
        await expect(
          client.createKey(acme.secret, {
            customerId: 'cus_1',
            allowedModelIds: [model.id],
            modelAllowances: [{ modelGroupIds: [groupId] }],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it("refuses a Model Group the key doesn't list, an unknown one, or one outside the ceiling", async () => {
        const { model, groupId } = await groupedModel();
        const otherGroupId = await insertModelGroup(app, db, 'budget', []);
        const issued = await issueKey('cus_1', { allowedModelIds: [model.id] });
        const invalid = { ok: false, code: 'INVALID_ARGUMENT' };

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelGroupIds: [groupId],
          }),
        ).resolves.toEqual(invalid);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelGroupIds: [UNKNOWN_ID],
            addToAllowedModels: true,
          }),
        ).resolves.toEqual(invalid);
        await request(app.getHttpServer())
          .patch(`/api/integrations/${acme.id}`)
          .set('Cookie', adaCookie)
          .send({
            allowedModelIds: [model.id],
            allowedModelGroupIds: [otherGroupId],
          })
          .expect(200);
        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelGroupIds: [groupId],
            addToAllowedModels: true,
          }),
        ).resolves.toEqual(invalid);
        await expect(client.getKey(acme.secret, issued.apiKey.id)).resolves.toEqual({
          ok: true,
          body: issued.apiKey,
        });
      });

      it('refuses to add a Model Group to a key that allows every Model', async () => {
        const { groupId } = await groupedModel();
        const issued = await issueKey('cus_1');

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelGroupIds: [groupId],
            addToAllowedModels: true,
          }),
        ).resolves.toEqual({ ok: false, code: 'FAILED_PRECONDITION' });
      });

      it('lets an update clear its Models while it keeps a Model Group, but never both', async () => {
        const { model, groupId } = await groupedModel();
        const issued = await issueKey('cus_1', { allowedModelIds: [model.id] });
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelIds: [model.id],
          modelGroupIds: [groupId],
          addToAllowedModels: true,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, created.body.id, {
            modelIds: [],
          }),
        ).resolves.toMatchObject({
          ok: true,
          body: { modelIds: [], modelGroupIds: [groupId] },
        });
        await expect(
          client.updateModelAllowance(acme.secret, issued.apiKey.id, created.body.id, {
            modelGroupIds: [],
          }),
        ).resolves.toEqual({ ok: false, code: 'INVALID_ARGUMENT' });
      });

      it('lets two Model Allowances hold one Model Group, keeping it allowed while either remains', async () => {
        const { model, groupId } = await groupedModel();
        const issued = await issueKey('cus_1', { allowedModelIds: [model.id] });
        const bundle = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelGroupIds: [groupId],
          addToAllowedModels: true,
        });
        if (!bundle.ok) throw new Error(`createModelAllowance failed with ${bundle.code}`);
        const topUp = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelGroupIds: [groupId],
        });
        if (!topUp.ok) throw new Error(`createModelAllowance failed with ${topUp.code}`);

        await client.deleteModelAllowance(acme.secret, issued.apiKey.id, bundle.body.id);

        await expect(
          client.createModelAllowance(acme.secret, issued.apiKey.id, {
            modelGroupIds: [groupId],
          }),
        ).resolves.toMatchObject({ ok: true });
      });

      it('takes its Model Groups away from the key when deleted', async () => {
        const { model, groupId } = await groupedModel();
        const issued = await issueKey('cus_1', { allowedModelIds: [model.id] });
        const created = await client.createModelAllowance(acme.secret, issued.apiKey.id, {
          modelGroupIds: [groupId],
          addToAllowedModels: true,
        });
        if (!created.ok) throw new Error(`createModelAllowance failed with ${created.code}`);

        await expect(
          client.deleteModelAllowance(acme.secret, issued.apiKey.id, created.body.id),
        ).resolves.toMatchObject({ ok: true });
        await eventually(() =>
          expect(authenticateWithApiKey(app, issued.key)).resolves.toMatchObject({
            user: { allowedModelIds: [model.id], allowedModelGroupIds: [] },
          }),
        );
      });
    });

    describe('isolation', () => {
      it("answers NOT_FOUND for another Integration's key on every operation", async () => {
        const globex = await createIntegration(app, adaCookie, {
          name: 'Globex',
        });
        const theirs = await client.createKey(globex.secret, {
          customerId: 'cus_1',
        });
        if (!theirs.ok) throw new Error(`createKey failed with ${theirs.code}`);
        const id = theirs.body.apiKey.id;
        const notFound = { ok: false, code: 'NOT_FOUND' };

        await expect(client.getKey(acme.secret, id)).resolves.toEqual(notFound);
        await expect(client.updateKey(acme.secret, id, { name: 'Mine' })).resolves.toEqual(
          notFound,
        );
        await expect(client.rotateKey(acme.secret, id)).resolves.toEqual(notFound);
        await expect(client.revokeKey(acme.secret, id)).resolves.toEqual(notFound);
        await expect(client.listKeys(acme.secret)).resolves.toEqual({
          ok: true,
          body: { keys: [] },
        });
        await eventually(() =>
          expect(authenticateWithApiKey(app, theirs.body.key)).resolves.toBeTruthy(),
        );
      });

      it("answers NOT_FOUND for an operator's key and for an id naming no key", async () => {
        const operatorKey = await createApiKey(app, adaCookie);
        const notFound = { ok: false, code: 'NOT_FOUND' };

        await expect(client.getKey(acme.secret, operatorKey.id)).resolves.toEqual(notFound);
        await expect(client.revokeKey(acme.secret, operatorKey.id)).resolves.toEqual(notFound);
        await expect(client.getKey(acme.secret, UNKNOWN_ID)).resolves.toEqual(notFound);
        await expect(client.getKey(acme.secret, 'not-a-key-id')).resolves.toEqual(notFound);
        await expect(authenticateWithApiKey(app, operatorKey.key)).resolves.toBeTruthy();
      });
    });
  });
}
