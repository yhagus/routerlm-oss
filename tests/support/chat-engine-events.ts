import { randomUUID } from 'node:crypto';
import type { INestApplicationContext } from '@nestjs/common';
import {
  CHAT_ENGINE_EVENT_FIELD,
  CHAT_ENGINE_EVENT_FORMAT_VERSION,
  CHAT_ENGINE_EVENTS_GROUP,
  CHAT_ENGINE_EVENTS_MAX_LENGTH,
  CHAT_ENGINE_EVENTS_STREAM,
  PROVIDER_ACCOUNT_DISABLE_EVENT_KIND,
  PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
  PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
  type ProviderAccountDisablePayload,
  type ProviderAccountFailurePayload,
  USAGE_LOG_EVENT_KIND,
} from '@/chat-engine/models/chat-engine-events';
import { RedisConnection } from '@/redis/providers/redis-connection';
import type { UsageJob } from '@/usage/models/usage-job';

const HANDLED_LIMIT_MS = 4000;
const POLL_INTERVAL_MS = 50;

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

export async function deleteChatEngineEvents(app: INestApplicationContext): Promise<void> {
  await app.get(RedisConnection).client.del(CHAT_ENGINE_EVENTS_STREAM);
}

export async function untilChatEngineEventsHandled(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const deadline = Date.now() + HANDLED_LIMIT_MS;
  for (;;) {
    const group = await queueWorkerGroup(client);
    if (group?.lag === 0 && group.pending === 0) return;
    if (Date.now() > deadline) {
      throw new Error(
        `The queue worker did not handle the chat engine events: ${JSON.stringify(group)}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function queueWorkerGroup(
  client: RedisConnection['client'],
): Promise<{ lag: unknown; pending: unknown } | undefined> {
  const groups: unknown = await client.xinfo('GROUPS', CHAT_ENGINE_EVENTS_STREAM).catch(() => []);
  if (!Array.isArray(groups)) return undefined;
  for (const group of groups) {
    if (!Array.isArray(group)) continue;
    const fields = new Map<unknown, unknown>();
    for (let index = 0; index < group.length; index += 2) {
      fields.set(group[index], group[index + 1]);
    }
    if (fields.get('name') === CHAT_ENGINE_EVENTS_GROUP) {
      return { lag: fields.get('lag'), pending: fields.get('pending') };
    }
  }
  return undefined;
}
