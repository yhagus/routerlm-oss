import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { usageLogs } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { startQueueWorker } from '@tests/support/chat-engine';
import {
  appendChatEngineEvent,
  deleteChatEngineEvents,
  untilChatEngineEventsHandled,
  usageLogEvent,
} from '@tests/support/chat-engine-events';
import { createTestApp } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';
import { sql } from 'drizzle-orm';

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
});
