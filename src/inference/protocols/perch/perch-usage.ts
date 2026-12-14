import { z } from 'zod';
import type { StopReason, TokenUsage } from '@/inference/models/internal-format';

export const perchUsageSchema = z
  .object({
    inputTokens: z.number().nullish(),
    outputTokens: z.number().nullish(),
    reasoningTokens: z.number().nullish(),
    cachedInputTokens: z.number().nullish(),
    cacheReadTokens: z.number().nullish(),
    cacheWriteTokens: z.number().nullish(),
    credit: z.number().nullish(),
  })
  .nullish();

export type PerchUsage = z.infer<typeof perchUsageSchema>;

export function tokenUsageOf(usage: PerchUsage): TokenUsage {
  if (usage === null || usage === undefined) {
    return {
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
      creditCost: null,
    };
  }
  const cacheReadTokens = usage.cachedInputTokens ?? usage.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
  const inputTokens =
    usage.inputTokens === null || usage.inputTokens === undefined
      ? null
      : usage.inputTokens - cacheReadTokens - cacheWriteTokens;
  return {
    inputTokens,
    outputTokens: usage.outputTokens ?? null,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens: usage.reasoningTokens ?? null,
    creditCost: usage.credit ?? null,
  };
}

const FINISH_REASONS = new Map<string, StopReason>([
  ['stop', 'end'],
  ['end_turn', 'end'],
  ['length', 'max-tokens'],
  ['max_tokens', 'max-tokens'],
  ['tool_use', 'tool-calls'],
  ['tool_calls', 'tool-calls'],
  ['stop_sequence', 'stop-sequence'],
  ['content_filter', 'content-filter'],
]);

export function stopReasonOf(finishReason: unknown): StopReason {
  return typeof finishReason === 'string' ? (FINISH_REASONS.get(finishReason) ?? 'other') : 'other';
}
