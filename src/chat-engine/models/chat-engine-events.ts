import { z } from 'zod';
import type { UsageJob } from '@/usage/models/usage-job';

export const CHAT_ENGINE_EVENTS_STREAM = 'routerlm:chat-engine:events';
export const CHAT_ENGINE_EVENTS_GROUP = 'queue-worker';
export const CHAT_ENGINE_EVENT_FIELD = 'event';
export const CHAT_ENGINE_EVENT_FORMAT_VERSION = 1;

export const CHAT_ENGINE_EVENTS_MAX_LENGTH = 100_000;

export const USAGE_LOG_EVENT_KIND = 'usage-log';

const envelopeSchema = z.object({
  id: z.uuid(),
  formatVersion: z.number().int(),
  kind: z.string(),
  payload: z.unknown(),
});

const usageLogPayloadSchema = z.custom<UsageJob>(
  (value) => typeof value === 'object' && value !== null && 'usageLogId' in value,
);

export type ChatEngineEvent = { id: string } & (
  | { kind: typeof USAGE_LOG_EVENT_KIND; payload: UsageJob }
  | { kind: 'unsupported'; reason: string }
);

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
  if (kind !== USAGE_LOG_EVENT_KIND) {
    return { id, kind: 'unsupported', reason: `kind ${kind}` };
  }
  const usageJob = usageLogPayloadSchema.safeParse(payload);
  if (!usageJob.success) {
    return { id, kind: 'unsupported', reason: 'a usage-log payload without usageLogId' };
  }
  return { id, kind: USAGE_LOG_EVENT_KIND, payload: usageJob.data };
}
