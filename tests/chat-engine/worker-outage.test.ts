import type { NestNodeApplication } from '@nestjs/platform-node';
import {
  type ChatEngine,
  CHAT_ENGINE_START_LIMIT_MS,
  startChatEngine,
  startQueueWorker,
} from '@tests/support/chat-engine';
import { deletePublishedSnapshot } from '@tests/support/chat-engine-snapshot';
import { createTestApp } from '@tests/support/test-app';

const READY_LIMIT_MS = 2000;
const SNAPSHOT_RELOAD_INTERVAL_MS = 100;
const RELOADS_WHILE_THE_WORKER_IS_DOWN = 5;

describe('Chat engine during a queue worker outage (e2e)', () => {
  let app: NestNodeApplication;
  let engine: ChatEngine;

  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deletePublishedSnapshot(app);
    engine = await startChatEngine(app, { snapshotReloadIntervalMs: SNAPSHOT_RELOAD_INTERVAL_MS });
  }, CHAT_ENGINE_START_LIMIT_MS);

  afterAll(async () => {
    await engine.stop();
    await app.close();
  });

  it('stays ready on its last snapshot after the worker stops', async () => {
    const worker = await startQueueWorker();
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

    await worker.close();
    await new Promise((resolve) =>
      setTimeout(resolve, SNAPSHOT_RELOAD_INTERVAL_MS * RELOADS_WHILE_THE_WORKER_IS_DOWN),
    );

    expect(await engine.health()).toMatchObject({ status: 'ok', publishedAt: expect.any(String) });
  });
});
