import { randomUUID } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  CHAT_ENGINE_EVENT_FIELD,
  CHAT_ENGINE_EVENT_FORMAT_VERSION,
  CHAT_ENGINE_EVENTS_GROUP,
  CHAT_ENGINE_EVENTS_MAX_LENGTH,
  CHAT_ENGINE_EVENTS_STREAM,
  PROVIDER_ACCOUNT_DISABLE_EVENT_KIND,
  PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
  PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
  USAGE_LOG_EVENT_KIND,
} from '@/chat-engine/models/chat-engine-events';
import type {
  ProviderAccountDisablePayload,
  ProviderAccountFailurePayload,
} from '@/chat-engine/schemas/chat-engine-event.schema';
import { RedisConnection } from '@/redis/providers/redis-connection';
import type { UsageJob } from '@/usage/models/usage-job';

const HANDLED_LIMIT_MS = 4000;
const POLL_INTERVAL_MS = 50;
const SETTLE_QUIET_MS = 200;

export interface ChatEngineEventEnvelope {
  id: string;
  formatVersion: number;
  kind: string;
  payload: unknown;
}

export function usageLogEvent(overrides: Partial<UsageJob> = {}): ChatEngineEventEnvelope {
  const payload: UsageJob = {
    usageLogId: randomUUID(),
    receivedAt: new Date().toISOString(),
    caller: { kind: 'unidentified' },
    modelId: null,
    modelName: 'smart',
    requestedModelName: 'smart',
    clientProtocol: 'openai-chat',
    isStreamed: false,
    httpStatus: 401,
    errorCode: 'invalid_api_key',
    errorOrigin: 'client',
    userAgent: 'events-test',
    clientIp: '127.0.0.1',
    servedBy: null,
    usage: null,
    units: null,
    requestBytes: 42,
    responseBytes: 64,
    timeToFirstTokenMs: null,
    isReasoningStreamed: false,
    finishReason: null,
    sentParameters: null,
    toolCount: 0,
    toolCallCount: 0,
    durationMs: 3,
    slotWaitMs: 0,
    isCancelled: false,
    isServedFromResponseCache: false,
    attempts: [],
    errorCapture: null,
    ...overrides,
  };
  return {
    id: randomUUID(),
    formatVersion: CHAT_ENGINE_EVENT_FORMAT_VERSION,
    kind: USAGE_LOG_EVENT_KIND,
    payload,
  };
}

export function providerAccountFailureEvent(
  payload: ProviderAccountFailurePayload,
): ChatEngineEventEnvelope {
  return envelopeOf(PROVIDER_ACCOUNT_FAILURE_EVENT_KIND, payload);
}

export function providerAccountDisableEvent(
  payload: ProviderAccountDisablePayload,
): ChatEngineEventEnvelope {
  return envelopeOf(PROVIDER_ACCOUNT_DISABLE_EVENT_KIND, payload);
}

export function providerAccountExhaustedEvent(
  payload: ProviderAccountFailurePayload,
): ChatEngineEventEnvelope {
  return envelopeOf(PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND, payload);
}

function envelopeOf(kind: string, payload: unknown): ChatEngineEventEnvelope {
  return { id: randomUUID(), formatVersion: CHAT_ENGINE_EVENT_FORMAT_VERSION, kind, payload };
}

export async function appendChatEngineEvent(
  app: INestApplicationContext,
  event: ChatEngineEventEnvelope,
): Promise<void> {
  await app
    .get(RedisConnection)
    .client.xadd(
      CHAT_ENGINE_EVENTS_STREAM,
      'MAXLEN',
      '~',
      CHAT_ENGINE_EVENTS_MAX_LENGTH,
      '*',
      CHAT_ENGINE_EVENT_FIELD,
      JSON.stringify(event),
    );
}

export interface StoredChatEngineEvent {
  streamId: string;
  rawEvent: string;
  envelope: ChatEngineEventEnvelope;
}

export async function newestChatEngineEventId(client: Redis): Promise<string> {
  const [newest] = await client.xrevrange(CHAT_ENGINE_EVENTS_STREAM, '+', '-', 'COUNT', 1);
  return newest?.[0] ?? '0';
}

export async function chatEngineEventsAfter(
  client: Redis,
  streamId: string,
): Promise<StoredChatEngineEvent[]> {
  const entries = await client.xrange(CHAT_ENGINE_EVENTS_STREAM, `(${streamId}`, '+');
  return entries.map(([entryId, fields]) => {
    const rawEvent = fields[fields.indexOf(CHAT_ENGINE_EVENT_FIELD) + 1];
    return { streamId: entryId, rawEvent, envelope: parseEnvelope(rawEvent) };
  });
}

export async function appendRawChatEngineEvent(client: Redis, rawEvent: string): Promise<void> {
  await client.xadd(
    CHAT_ENGINE_EVENTS_STREAM,
    'MAXLEN',
    '~',
    CHAT_ENGINE_EVENTS_MAX_LENGTH,
    '*',
    CHAT_ENGINE_EVENT_FIELD,
    rawEvent,
  );
}

function parseEnvelope(rawEvent: string): ChatEngineEventEnvelope {
  const parsed: unknown = JSON.parse(rawEvent);
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'id' in parsed &&
    typeof parsed.id === 'string' &&
    'formatVersion' in parsed &&
    typeof parsed.formatVersion === 'number' &&
    'kind' in parsed &&
    typeof parsed.kind === 'string'
  ) {
    const payload = 'payload' in parsed ? parsed.payload : undefined;
    return { id: parsed.id, formatVersion: parsed.formatVersion, kind: parsed.kind, payload };
  }
  throw new Error(`The chat engine wrote an event that is not an envelope: ${rawEvent}`);
}

export async function deleteChatEngineEvents(app: INestApplicationContext): Promise<void> {
  await app.get(RedisConnection).client.del(CHAT_ENGINE_EVENTS_STREAM);
}

export async function untilChatEngineEventsHandled(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const deadline = Date.now() + HANDLED_LIMIT_MS;
  for (;;) {
    const group = await queueWorkerGroup(client);
    if (group !== undefined && isCaughtUp(group)) return;
    if (Date.now() > deadline) {
      throw new Error(
        `The queue worker did not handle the chat engine events: ${JSON.stringify(group)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

export async function untilChatEngineEventsSettle(client: Redis): Promise<void> {
  const deadline = Date.now() + HANDLED_LIMIT_MS;
  let lastEntriesRead: unknown;
  let caughtUpSince = Date.now();
  for (;;) {
    const group = await queueWorkerGroup(client);
    if (group === undefined) return;
    if (!isCaughtUp(group) || group.entriesRead !== lastEntriesRead) {
      lastEntriesRead = group.entriesRead;
      caughtUpSince = Date.now();
    } else if (Date.now() - caughtUpSince >= SETTLE_QUIET_MS) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `The queue worker did not handle the chat engine events: ${JSON.stringify(group)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

interface QueueWorkerGroup {
  lag: unknown;
  pending: unknown;
  entriesRead: unknown;
}

function isCaughtUp(group: QueueWorkerGroup): boolean {
  return group.lag === 0 && group.pending === 0;
}

async function queueWorkerGroup(client: Redis): Promise<QueueWorkerGroup | undefined> {
  const groups: unknown = await client.xinfo('GROUPS', CHAT_ENGINE_EVENTS_STREAM).catch(() => []);
  if (!Array.isArray(groups)) return undefined;
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    const fields = new Map<unknown, unknown>();
    for (let index = 0; index < group.length; index += 2) {
      fields.set(group[index], group[index + 1]);
    }
    if (fields.get('name') === CHAT_ENGINE_EVENTS_GROUP) {
      return {
        lag: fields.get('lag'),
        pending: fields.get('pending'),
        entriesRead: fields.get('entries-read'),
      };
    }
  }
  return undefined;
}
