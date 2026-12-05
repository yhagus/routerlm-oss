import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import request, { type Test } from 'supertest';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { type ChatEngine, listeningUrlOf, startChatEngine, startQueueWorker } from './chat-engine';
import { readPublishedSnapshot } from './chat-engine-snapshot';

export type ChatPath = '/v1/chat/completions' | '/v1/messages' | '/v1/responses';

export interface ChatClient {
  baseUrl: string;
  post(path: ChatPath): Test;
  stop(): Promise<void>;
}

export const isRustChatEngine = process.env.TEST_CHAT_ENGINE === 'rust';

const SNAPSHOT_LIMIT_MS = 4000;
const POLL_INTERVAL_MS = 20;

export async function startChatClient(app: NestNodeApplication): Promise<ChatClient> {
  return isRustChatEngine ? startRustChatClient(app) : startNestChatClient(app);
}

async function startNestChatClient(app: NestNodeApplication): Promise<ChatClient> {
  const baseUrl = await listeningUrlOf(app);
  return {
    baseUrl,
    post: (path) => request(baseUrl).post(path),
    stop: async () => {},
  };
}

async function startRustChatClient(app: NestNodeApplication): Promise<ChatClient> {
  const worker = await startQueueWorker();
  const engine = await startChatEngine(app);
  await untilEngineHoldsSnapshotPublishedAfter(app, engine, new Date(0));
  waitForTheEngineOnSnapshotChanges(app, engine);
  return {
    baseUrl: engine.baseUrl,
    post: (path) => request(engine.baseUrl).post(path),
    stop: async () => {
      await engine.stop();
      await worker.close();
    },
  };
}

function waitForTheEngineOnSnapshotChanges(app: NestNodeApplication, engine: ChatEngine): void {
  const snapshots = app.get(SnapshotService);
  const announceChange = snapshots.changed.bind(snapshots);
  snapshots.changed = async () => {
    const changedAt = new Date();
    await announceChange();
    await untilEngineHoldsSnapshotPublishedAfter(app, engine, changedAt);
  };
}

async function untilEngineHoldsSnapshotPublishedAfter(
  app: INestApplicationContext,
  engine: ChatEngine,
  changedAt: Date,
): Promise<void> {
  const deadline = Date.now() + SNAPSHOT_LIMIT_MS;
  for (;;) {
    const published = await readPublishedSnapshot(app);
    if (published !== null && new Date(published.publishedAt) >= changedAt) {
      if (await holdsSnapshot(engine, published.publishedAt)) return;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `The chat engine did not load a snapshot published after ${changedAt.toISOString()}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function holdsSnapshot(engine: ChatEngine, publishedAt: string): Promise<boolean> {
  const health = await engine.health();
  if (health.status === 'ok' && health.publishedAt === publishedAt) return true;
  return engine.output().includes(`published_at=${publishedAt}`);
}
