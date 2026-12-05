import { z } from 'zod';
import { DISABLE_CAUSES } from '@/upstream/models/disabled-reason';
import type { UsageJob } from '@/usage/models/usage-job';

export const CHAT_ENGINE_EVENTS_STREAM = 'routerlm:chat-engine:events';
export const CHAT_ENGINE_EVENTS_GROUP = 'queue-worker';
export const CHAT_ENGINE_EVENT_FIELD = 'event';
export const CHAT_ENGINE_EVENT_FORMAT_VERSION = 1;

export const CHAT_ENGINE_EVENTS_MAX_LENGTH = 100_000;

export const USAGE_LOG_EVENT_KIND = 'usage-log';
export const PROVIDER_ACCOUNT_FAILURE_EVENT_KIND = 'provider-account-failure';
export const PROVIDER_ACCOUNT_DISABLE_EVENT_KIND = 'provider-account-disable';
export const PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND = 'provider-account-exhausted';

const envelopeSchema = z.object({
  id: z.uuid(),
  formatVersion: z.number().int(),
  kind: z.string(),
  payload: z.unknown(),
});

const usageLogPayloadSchema = z.custom<UsageJob>(
  (value) => typeof value === 'object' && value !== null && 'usageLogId' in value,
);

const providerAccountFailurePayloadSchema = z.object({
  providerAccountId: z.uuid(),
  lastError: z.string(),
});

const providerAccountDisablePayloadSchema = providerAccountFailurePayloadSchema.extend({
  cause: z.enum(DISABLE_CAUSES),
  upstreamStatus: z.number().int().nullable(),
});

export type ProviderAccountFailurePayload = z.infer<typeof providerAccountFailurePayloadSchema>;
export type ProviderAccountDisablePayload = z.infer<typeof providerAccountDisablePayloadSchema>;

export type ChatEngineEvent = { id: string } & (
  | { kind: typeof USAGE_LOG_EVENT_KIND; payload: UsageJob }
  | { kind: typeof PROVIDER_ACCOUNT_FAILURE_EVENT_KIND; payload: ProviderAccountFailurePayload }
  | { kind: typeof PROVIDER_ACCOUNT_DISABLE_EVENT_KIND; payload: ProviderAccountDisablePayload }
  | { kind: typeof PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND; payload: ProviderAccountFailurePayload }
  | { kind: 'unsupported'; reason: string }
);

export type ProviderAccountEvent = Extract<
  ChatEngineEvent,
  { payload: ProviderAccountFailurePayload }
>;

export function chatEngineEventOf(serialized: string): ChatEngineEvent | { kind: 'malformed' } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return { kind: 'malformed' };
  }
  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    return { kind: 'malformed' };
  }
  const { id, formatVersion, kind, payload } = envelope.data;
  if (formatVersion !== CHAT_ENGINE_EVENT_FORMAT_VERSION) {
    return { id, kind: 'unsupported', reason: `format version ${formatVersion}` };
  }
  switch (kind) {
    case USAGE_LOG_EVENT_KIND: {
      const usageJob = usageLogPayloadSchema.safeParse(payload);
      if (!usageJob.success) {
        return { id, kind: 'unsupported', reason: 'a usage-log payload without usageLogId' };
      }
      return { id, kind, payload: usageJob.data };
    }
    case PROVIDER_ACCOUNT_FAILURE_EVENT_KIND:
    case PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND: {
      const failure = providerAccountFailurePayloadSchema.safeParse(payload);
      if (!failure.success) {
        return { id, kind: 'unsupported', reason: `a ${kind} payload of the wrong shape` };
      }
      return { id, kind, payload: failure.data };
    }
    case PROVIDER_ACCOUNT_DISABLE_EVENT_KIND: {
      const disable = providerAccountDisablePayloadSchema.safeParse(payload);
      if (!disable.success) {
        return { id, kind: 'unsupported', reason: `a ${kind} payload of the wrong shape` };
      }
      return { id, kind, payload: disable.data };
    }
    default:
      return { id, kind: 'unsupported', reason: `kind ${kind}` };
  }
}
