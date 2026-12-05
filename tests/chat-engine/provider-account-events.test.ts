import type { INestApplicationContext } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { providers } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import {
  appendChatEngineEvent,
  deleteChatEngineEvents,
  providerAccountDisableEvent,
  providerAccountExhaustedEvent,
  providerAccountFailureEvent,
  untilChatEngineEventsHandled,
} from '@tests/support/chat-engine-events';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { insertAnthropicMessagesModel, setProviderQuirks } from '@tests/support/inference';
import { GENERAL_REMAINS, REMAINS_PATH, remainsReply } from '@tests/support/minimax-m-plan-remains';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { startQueueWorker } = await import('@tests/support/chat-engine');

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const HOUR_MS = 60 * 60_000;

describe('Provider Account events from the chat engine (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: INestApplicationContext;
  let quotaUpstream: FakeUpstream;
  let providerId: string;
  let cookie: string;
  let providerAccountId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    await deleteChatEngineEvents(app);
    worker = await startQueueWorker();
    quotaUpstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    await deleteAllUpstreamData(app);
    quotaUpstream.reset();
    cookie = await setUpFirstUser(app, OPERATOR);
    ({ providerAccountId, providerId } = await insertAnthropicMessagesModel(app, db, {
      modelName: 'smart',
      baseUrl: 'http://127.0.0.1:9',
    }));
  });

  afterAll(async () => {
    await quotaUpstream.close();
    await worker.close();
    await app.close();
  });

  async function listedAccount(): Promise<Record<string, unknown>> {
    const list = await request(app.getHttpServer())
      .get('/api/provider-accounts')
      .set('Cookie', cookie)
      .expect(200);
    return list.body.find((account: { id: string }) => account.id === providerAccountId);
  }

  it('records the last error a provider-account-failure event carries', async () => {
    await appendChatEngineEvent(
      app,
      providerAccountFailureEvent({ providerAccountId, lastError: 'rate_limited: slow down' }),
    );
    await untilChatEngineEventsHandled(app);

    expect(await listedAccount()).toMatchObject({
      isEnabled: true,
      lastError: 'rate_limited: slow down',
      lastErrorAt: expect.any(String),
    });
  });

  it('disables the account a provider-account-disable event names, with the Nest reason', async () => {
    await appendChatEngineEvent(
      app,
      providerAccountDisableEvent({
        providerAccountId,
        cause: 'refused-key',
        upstreamStatus: 401,
        lastError: 'unauthorized: invalid x-api-key',
      }),
    );
    await untilChatEngineEventsHandled(app);

    expect(await listedAccount()).toMatchObject({
      isEnabled: false,
      disabledReason: 'The upstream refused this key (HTTP 401)',
      lastError: 'unauthorized: invalid x-api-key',
    });
  });

  it('records the failure and reads the quota of the account a provider-account-exhausted event names', async () => {
    await db
      .update(providers)
      .set({ quotaReader: 'minimax-m-plan' })
      .where(eq(providers.id, providerId));
    await setProviderQuirks(app, db, providerId, { quotaBaseUrl: quotaUpstream.baseUrl });
    const weeklyResetsAt = new Date(Date.now() + 48 * HOUR_MS);
    quotaUpstream.reply(
      remainsReply([
        {
          ...GENERAL_REMAINS,
          end_time: Date.now() + HOUR_MS,
          weekly_end_time: weeklyResetsAt.getTime(),
          current_interval_remaining_percent: 0,
          current_weekly_remaining_percent: 0,
        },
      ]),
    );

    await appendChatEngineEvent(
      app,
      providerAccountExhaustedEvent({
        providerAccountId,
        lastError: 'exhausted: usage limit exceeded',
      }),
    );
    await untilChatEngineEventsHandled(app);

    expect(quotaUpstream.lastRequest.path).toBe(REMAINS_PATH);
    expect(await listedAccount()).toMatchObject({
      lastError: 'exhausted: usage limit exceeded',
      cooldownCause: 'exhausted',
      cooldownEndsAt: weeklyResetsAt.toISOString(),
    });
  });

  it('applies a provider account event delivered twice once', async () => {
    const event = providerAccountDisableEvent({
      providerAccountId,
      cause: 'repeated-refusals',
      upstreamStatus: 403,
      lastError: 'unauthorized: forbidden',
    });
    await appendChatEngineEvent(app, event);
    await untilChatEngineEventsHandled(app);
    await request(app.getHttpServer())
      .patch(`/api/provider-accounts/${providerAccountId}`)
      .set('Cookie', cookie)
      .send({ isEnabled: true })
      .expect(200);

    await appendChatEngineEvent(app, event);
    await untilChatEngineEventsHandled(app);

    expect(await listedAccount()).toMatchObject({ isEnabled: true, disabledReason: null });
  });
});
