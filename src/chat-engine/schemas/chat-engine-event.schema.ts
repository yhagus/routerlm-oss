import { z } from 'zod';
import { DISABLE_CAUSES } from '@/upstream/models/disabled-reason';

export const chatEngineEventEnvelopeSchema = z.object({
  id: z.uuid(),
  formatVersion: z.number().int(),
  kind: z.string(),
  payload: z.unknown(),
});

export const providerAccountFailurePayloadSchema = z.object({
  providerAccountId: z.uuid(),
  lastError: z.string(),
});
export type ProviderAccountFailurePayload = z.infer<typeof providerAccountFailurePayloadSchema>;

export const providerAccountDisablePayloadSchema = providerAccountFailurePayloadSchema.extend({
  cause: z.enum(DISABLE_CAUSES),
  upstreamStatus: z.number().int().nullable(),
});
export type ProviderAccountDisablePayload = z.infer<typeof providerAccountDisablePayloadSchema>;
