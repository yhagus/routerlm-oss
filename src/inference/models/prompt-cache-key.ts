import { createHash } from 'node:crypto';
import type { UsageCaller } from '@/usage/models/usage-job';

export type PromptCacheKeyOwner = Exclude<UsageCaller, { kind: 'unidentified' }>;

export function promptCacheKey(
  owner: PromptCacheKeyOwner,
  destinationId: string,
  conversationFingerprint: string,
): string {
  const ownerId = owner.kind === 'api-key' ? owner.apiKeyId : owner.userId;
  return createHash('sha256')
    .update(`${owner.kind}:${ownerId}:${destinationId}:${conversationFingerprint}`)
    .digest('base64url');
}
