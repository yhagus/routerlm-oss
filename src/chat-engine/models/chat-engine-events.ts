import type { z } from 'zod';
import {
  chatEngineEventEnvelopeSchema,
  type ProviderAccountDisablePayload,
  providerAccountDisablePayloadSchema,
  type ProviderAccountFailurePayload,
  providerAccountFailurePayloadSchema,
} from '@/chat-engine/schemas/chat-engine-event.schema';
import type { UsageJob } from '@/usage/models/usage-job';
import { usageJobSchema } from '@/usage/schemas/usage-job.schema';

export const CHAT_ENGINE_EVENTS_STREAM = 'routerlm:chat-engine:events';
export const CHAT_ENGINE_EVENTS_GROUP = 'queue-worker';
export const CHAT_ENGINE_EVENT_FIELD = 'event';
export const CHAT_ENGINE_EVENT_FORMAT_VERSION = 1;

export const CHAT_ENGINE_EVENTS_MAX_LENGTH = 100_000;

export const USAGE_LOG_EVENT_KIND = 'usage-log';
export const PROVIDER_ACCOUNT_FAILURE_EVENT_KIND = 'provider-account-failure';
export const PROVIDER_ACCOUNT_DISABLE_EVENT_KIND = 'provider-account-disable';
export const PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND = 'provider-account-exhausted';

export interface ChatEngineEventPayloads {
  [USAGE_LOG_EVENT_KIND]: UsageJob;
  [PROVIDER_ACCOUNT_FAILURE_EVENT_KIND]: ProviderAccountFailurePayload;
  [PROVIDER_ACCOUNT_DISABLE_EVENT_KIND]: ProviderAccountDisablePayload;
  [PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND]: ProviderAccountFailurePayload;
}

export type ChatEngineEventKind = keyof ChatEngineEventPayloads;

export interface KnownChatEngineEvent<Kind extends ChatEngineEventKind = ChatEngineEventKind> {
  id: string;
  kind: Kind;
  payload: ChatEngineEventPayloads[Kind];
}

export type ChatEngineEvent =
  | KnownChatEngineEvent
  | { kind: 'unsupported'; id: string; reason: string }
  | { kind: 'malformed' };

const PAYLOAD_SCHEMAS: { [Kind in ChatEngineEventKind]: z.ZodType<ChatEngineEventPayloads[Kind]> } =
  {
    [USAGE_LOG_EVENT_KIND]: usageJobSchema,
    [PROVIDER_ACCOUNT_FAILURE_EVENT_KIND]: providerAccountFailurePayloadSchema,
    [PROVIDER_ACCOUNT_DISABLE_EVENT_KIND]: providerAccountDisablePayloadSchema,
    [PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND]: providerAccountFailurePayloadSchema,
  };

export function chatEngineEventOf(serialized: string): ChatEngineEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return { kind: 'malformed' };
  }
  const envelope = chatEngineEventEnvelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    return { kind: 'malformed' };
  }
  const { id, formatVersion, kind, payload } = envelope.data;
  if (formatVersion !== CHAT_ENGINE_EVENT_FORMAT_VERSION) {
    return { id, kind: 'unsupported', reason: `format version ${formatVersion}` };
  }
  if (!isChatEngineEventKind(kind)) {
    return { id, kind: 'unsupported', reason: `kind ${kind}` };
  }
  return knownEventOf(id, kind, payload);
}

function isChatEngineEventKind(kind: string): kind is ChatEngineEventKind {
  return Object.hasOwn(PAYLOAD_SCHEMAS, kind);
}

function knownEventOf<Kind extends ChatEngineEventKind>(
  id: string,
  kind: Kind,
  payload: unknown,
): ChatEngineEvent {
  const parsedPayload = PAYLOAD_SCHEMAS[kind].safeParse(payload);
  if (!parsedPayload.success) {
    return { id, kind: 'unsupported', reason: `a ${kind} payload of the wrong shape` };
  }
  const event: KnownChatEngineEvent<Kind> = { id, kind, payload: parsedPayload.data };
  return event;
}
