import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { WorkerModule } from '@/worker.module';
import { createApiKey } from '@tests/support/api-keys';
import { eventuallyPublished } from '@tests/support/chat-engine-snapshot';
import { insertOpenAiChatModel, UPSTREAM_KEY } from '@tests/support/inference';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

describe('Snapshot published for the chat engine (e2e)', () => {
  let app: NestNodeApplication;
  let worker: INestApplicationContext;
  let cookie: string;
  let apiKeyId: string;

  beforeAll(async () => {
    const testApp = await createTestApp();
    app = testApp.app;
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, { email: 'ops@example.com', password: 'ops password' });
    ({ id: apiKeyId } = await createApiKey(app, cookie, { name: 'engine client' }));
    await insertOpenAiChatModel(app, testApp.db, {
      modelName: 'smart',
      baseUrl: 'http://upstream.invalid/v1',
    });

    const workerModule = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    worker = await workerModule.init();
  });

  afterAll(async () => {
    await request(app.getHttpServer())
      .delete('/api/settings/concurrency-wait')
      .set('Cookie', cookie)
      .expect(200);
    await worker.close();
    await app.close();
  });

  it('names the API Keys and Models that exist when the worker starts', async () => {
    await eventuallyPublished(worker, ({ snapshot }) => {
      expect(snapshot.apiKeys.map((apiKey) => apiKey.id)).toContain(apiKeyId);
      expect(snapshot.models.map((model) => model.name)).toEqual(['smart']);
    });
  });

  it('names the owning User of every API Key, Model and Provider Account, and null for global entries', async () => {
    const ownerId = await workspaceOwnerId(app);

    await eventuallyPublished(worker, ({ snapshot }) => {
      expect(snapshot.apiKeys.find((apiKey) => apiKey.id === apiKeyId)?.userId).toBe(ownerId);
      expect(snapshot.models.map((model) => model.userId)).toEqual([ownerId]);
      expect(snapshot.providers.map((provider) => provider.userId)).toEqual([null]);
      expect(snapshot.upstreamModels.map((upstreamModel) => upstreamModel.userId)).toEqual([null]);
      const accounts = snapshot.providers.flatMap((provider) => provider.providerAccounts);
      expect(accounts.map((account) => account.userId)).toEqual([ownerId]);
    });
  });

  it('keeps Provider Account keys encrypted', async () => {
    await eventuallyPublished(worker, ({ snapshot }) => {
      const [account] = snapshot.providers.flatMap((provider) => provider.providerAccounts);
      expect(account.credential).toEqual({
        kind: 'api-key',
        encryptedKey: expect.stringMatching(/^v1\./),
      });
      expect(JSON.stringify(snapshot)).not.toContain(UPSTREAM_KEY);
    });
  });

  it('drops an API Key revoked on the dashboard', async () => {
    await request(app.getHttpServer())
      .post(`/api/api-keys/${apiKeyId}/revoke`)
      .set('Cookie', cookie)
      .expect(204);

    await eventuallyPublished(worker, ({ snapshot }) => {
      expect(snapshot.apiKeys.map((apiKey) => apiKey.id)).not.toContain(apiKeyId);
    });
  });

  it('carries a Concurrency Limit wait changed on the dashboard', async () => {
    await request(app.getHttpServer())
      .put('/api/settings/concurrency-wait')
      .set('Cookie', cookie)
      .send({ seconds: 17 })
      .expect(200);

    await eventuallyPublished(worker, ({ snapshot }) => {
      expect(snapshot.concurrencyWaitSeconds).toBe(17);
    });
  });
});
