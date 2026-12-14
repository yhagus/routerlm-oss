import { z } from 'zod';

const timeZone = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return !/^[+-]/.test(value);
  } catch {
    return false;
  }
}, 'Choose an IANA time zone');

export const warmUpSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('recovery'), upstreamModelId: z.uuid() }),
  z.object({
    mode: z.literal('scheduled'),
    upstreamModelId: z.uuid(),
    timeZone,
    times: z
      .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
      .nonempty()
      .transform((times) => [...new Set(times)].sort()),
  }),
]);
export type WarmUp = z.infer<typeof warmUpSchema>;
export const configureWarmUpSchema = z.object({
  accountIds: z
    .array(z.uuid())
    .nonempty()
    .transform((ids) => [...new Set(ids)]),
  warmUp: warmUpSchema.nullable(),
});
export type ConfigureWarmUp = z.infer<typeof configureWarmUpSchema>;

export interface WarmUpState {
  since?: number;
  resetAt?: number;
  attempts?: number;
  closed?: boolean;
  retryAt?: number;
  lastScheduledMinute?: number;
  lastSuccessAt?: number;
  checkedAt?: number;
  status?: 'success' | 'skipped' | 'failed';
  reason?: string;
  claim?: string;
  claimUntil?: number;
}
