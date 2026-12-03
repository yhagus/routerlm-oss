import { z } from 'zod';
import type { FinishReason } from '@/db/schemas';

export const KEPT_FINISH_REASONS = [
  'stop',
  'length',
  'tool_calls',
] as const satisfies readonly FinishReason[];

const tokenCountSchema = z.number().int().nonnegative().nullable();

export const cachedAnswerSchema = z.object({
  body: z.string(),
  usage: z
    .object({
      inputTokens: tokenCountSchema,
      outputTokens: tokenCountSchema,
      cacheReadTokens: tokenCountSchema,
      cacheWriteTokens: tokenCountSchema,
      reasoningTokens: tokenCountSchema,
      creditCost: z.number().nonnegative().nullable(),
    })
    .nullable(),
  finishReason: z.enum(KEPT_FINISH_REASONS),
  toolCallCount: z.number().int().nonnegative(),
});
export type CachedAnswer = z.infer<typeof cachedAnswerSchema>;
