import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import {
  type ChatEngine,
  CHAT_ENGINE_START_LIMIT_MS,
  startChatEngine,
  startQueueWorker,
} from '@tests/support/chat-engine';
import { deletePublishedSnapshot, eventuallyPublished } from '@tests/support/chat-engine-snapshot';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';

const READY_LIMIT_MS = 2000;

describe('Chat engine readiness (e2e)', () => {
  let app: NestNodeApplication;
  let worker: INestApplicationContext | undefined;
  let engine: ChatEngine;
  let cookie: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUsers(app);
    cookie = await setUpFirstUser(app, { email: 'ops@example.com', password: 'ops password' });
    await deletePublishedSnapshot(app);
    engine = await startChatEngine(app);
  }, CHAT_ENGINE_START_LIMIT_MS);

  afterAll(async () => {
    await request(app.getHttpServer())
      .delete('/api/settings/concurrency-wait')
      .set('Cookie', cookie)
      .expect(200);
    await engine.stop();
    await worker?.close();
    await app.close();
  });

  it('is not ready before the worker publishes a snapshot', async () => {
    expect(await engine.health()).toEqual({ status: 'not-ready' });
  });

  it.each(['/v1/chat/completions', '/v1/messages', '/v1/responses'])(
    'answers %s with 503 not-ready before it holds a snapshot',
    async (path) => {
      const response = await fetch(`${engine.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer rlm_unknown' },
        body: JSON.stringify({ model: 'smart', messages: [] }),
      });

      expect(response.status).toBe(503);
      expect(response.headers.get('x-routerlm-chat-engine')).toBe('not-ready');
    },
  );

  it('is ready once the worker publishes a snapshot', async () => {
    worker = await startQueueWorker();

    await vi.waitFor(
      async () =>
        expect(await engine.health()).toMatchObject({
          status: 'ok',
          publishedAt: expect.any(String),
        }),
      {
        timeout: READY_LIMIT_MS,
      },
    );
  });

  it('loads the snapshot a dashboard change publishes', async () => {
    await request(app.getHttpServer())
      .put('/api/settings/concurrency-wait')
      .set('Cookie', cookie)
      .send({ seconds: 17 })
      .expect(200);
    let publishedAt = '';
    await eventuallyPublished(app, (published) => {
      expect(published.snapshot.concurrencyWaitSeconds).toBe(17);
      publishedAt = published.publishedAt;
    });

    await vi.waitFor(async () => expect((await engine.health()).publishedAt).toBe(publishedAt), {
      timeout: READY_LIMIT_MS,
    });
  });
});
