import type { TokenUsage } from '@/inference/models/internal-format';

export type UsageLogMetadata = { type: 'workbuddy'; creditCost: number | null };

const WORKBUDDY_PROVIDER_SLUG = 'workbuddy';

export function usageMetadataOf(
  providerSlug: string | null | undefined,
  usage: TokenUsage | null,
): UsageLogMetadata | null {
  if (providerSlug !== WORKBUDDY_PROVIDER_SLUG) {
    return null;
  }
  return { type: 'workbuddy', creditCost: usage?.creditCost ?? null };
}
