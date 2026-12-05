import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import { USAGE_QUEUE } from '@/queue/models/queue-names';
import { usageLogs } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import {
  appendChatEngineEvent,
  deleteChatEngineEvents,
  untilChatEngineEventsHandled,
  usageLogEvent,
} from '@tests/support/chat-engine-events';
import { truncateTables } from '@tests/support/truncate';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp } = await import('@tests/support/test-app');
const { startQueueWorker } = await import('@tests/support/chat-engine');

describe('Chat engine events (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: INestApplicationContext;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    await deleteChatEngineEvents(app);
    worker = await startQueueWorker();
  });

  beforeEach(async () => {
    await untilUsageQueueIsDrained(app.get<Queue>(getQueueToken(USAGE_QUEUE)));
    await truncateTables(app, sql.raw('usage_logs'));
  });

  afterAll(async () => {
    await worker.close();
    await app.close();
  });

  it('writes the Usage Log a usage-log event carries', async () => {
    const event = usageLogEvent({ httpStatus: 401, userAgent: 'engine-client' });

    await appendChatEngineEvent(app, event);
    await untilChatEngineEventsHandled(app);

    expect(await db.select().from(usageLogs)).toMatchObject([
      { httpStatus: 401, userAgent: 'engine-client', clientProtocol: 'openai-chat' },
    ]);
  });

  it('writes one Usage Log for an event delivered twice', async () => {
    const event = usageLogEvent();

    await appendChatEngineEvent(app, event);
    await appendChatEngineEvent(app, event);
    await untilChatEngineEventsHandled(app);

    expect(await db.select().from(usageLogs)).toHaveLength(1);
  });

  it('acknowledges an event of an unknown format version without writing', async () => {
    await appendChatEngineEvent(app, { ...usageLogEvent(), formatVersion: 99 });

    await untilChatEngineEventsHandled(app);

    expect(await db.select().from(usageLogs)).toEqual([]);
  });

  it('acknowledges a usage-log event whose payload is not a Usage Log without writing', async () => {
    await appendChatEngineEvent(app, { ...usageLogEvent(), payload: { usageLogId: randomUUID() } });

    await untilChatEngineEventsHandled(app);

    expect(await db.select().from(usageLogs)).toEqual([]);
  });

  it('acknowledges an event of an unknown kind without writing', async () => {
    await appendChatEngineEvent(app, { ...usageLogEvent(), kind: 'provider-account-renamed' });

    await untilChatEngineEventsHandled(app);

    expect(await db.select().from(usageLogs)).toEqual([]);
  });
});
