import { createHash } from 'node:crypto';
import type { SnapshotProviderAccount } from '@/snapshot/models/snapshot';
import type { AffinityOwner, AffinityState } from '@/inference/schemas/affinity.schema';
import type { TokenUsage } from './internal-format';
import type { PromptCacheKeyOwner } from './prompt-cache-key';
import { type AttemptPath, servingProviderAccounts } from './route-selection';

export interface AffinityBinding {
  key: string;
  owner: AffinityOwner;
  upstreamModelId: string;
  conversationFingerprint: string | null;
}

export interface PathAffinity {
  binding: AffinityBinding;
  boundTier: SnapshotProviderAccount[];
  homeAccountId: string;
  boundAccountId: string;
  boundState: AffinityState;
}

export interface AffinityChoice {
  providerAccountId: string;
  state: AffinityState;
}

export interface PromptCacheReading {
  inputTokens: number;
  cacheReadTokens: number | null;
}

export function promptCacheReadingOf(usage: TokenUsage | null): PromptCacheReading | null {
  if (usage === null || usage.inputTokens === null) {
    return null;
  }
  const { inputTokens, cacheReadTokens, cacheWriteTokens } = usage;
  return {
    inputTokens: inputTokens + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0),
    cacheReadTokens,
  };
}

export function affinityOwnerOf(owner: PromptCacheKeyOwner): AffinityOwner {
  if (owner.kind === 'playground') {
    return { kind: 'playground', userId: owner.userId };
  }
  return {
    kind: 'api-key',
    apiKeyId: owner.apiKeyId,
    customer: owner.customer
      ? { integrationId: owner.customer.integrationId, customerId: owner.customer.customerId }
      : null,
  };
}

export function affinityBindingOf(
  owner: AffinityOwner,
  path: AttemptPath,
  conversationFingerprint: string | null,
): AffinityBinding {
  const ownerId = owner.kind === 'api-key' ? owner.apiKeyId : owner.userId;
  const ownerKey = `${owner.kind}:${ownerId}:${path.upstreamModel.id}`;
  return {
    key: conversationFingerprint === null ? ownerKey : `${ownerKey}:${conversationFingerprint}`,
    owner,
    upstreamModelId: path.upstreamModel.id,
    conversationFingerprint,
  };
}

export function priorityTiersOf(accounts: SnapshotProviderAccount[]): SnapshotProviderAccount[][] {
  const tiers: SnapshotProviderAccount[][] = [];
  for (const account of accounts) {
    const currentTier = tiers.at(-1);
    if (currentTier?.[0].priority === account.priority) {
      currentTier.push(account);
    } else {
      tiers.push([account]);
    }
  }
  return tiers;
}

export function hasSharedTopTier(path: AttemptPath): boolean {
  const [topTier] = priorityTiersOf(servingProviderAccounts(path));
  return topTier !== undefined && topTier.length > 1;
}

export function pathAffinityOf(
  binding: AffinityBinding,
  path: AttemptPath,
  movedAccountId: string | undefined,
): PathAffinity | null {
  const [topTier] = priorityTiersOf(servingProviderAccounts(path));
  const [homeAccount] = rendezvousOrder(binding.key, topTier ?? []);
  if (!homeAccount) {
    return null;
  }
  const movedAccount = topTier.find((account) => account.id === movedAccountId);
  return {
    binding,
    boundTier: topTier,
    homeAccountId: homeAccount.id,
    boundAccountId: movedAccount?.id ?? homeAccount.id,
    boundState: movedAccount ? 'moved' : 'home',
  };
}

export function accountsInAffinityOrder(
  path: AttemptPath,
  affinity: PathAffinity | null,
): SnapshotProviderAccount[] {
  const accounts = servingProviderAccounts(path);
  if (!affinity) {
    return accounts;
  }
  return priorityTiersOf(accounts).flatMap((tier) => {
    const ordered = rendezvousOrder(affinity.binding.key, tier);
    const bound = ordered.filter((account) => account.id === affinity.boundAccountId);
    const others = ordered.filter((account) => account.id !== affinity.boundAccountId);
    return [...bound, ...others];
  });
}

export function affinityAfterAnswer(
  affinity: PathAffinity,
  answeredAccountId: string,
  isBoundAccountOnlyFull: boolean,
): AffinityChoice {
  const isAnsweredInTier = affinity.boundTier.some((account) => account.id === answeredAccountId);
  if (
    answeredAccountId === affinity.boundAccountId ||
    isBoundAccountOnlyFull ||
    !isAnsweredInTier
  ) {
    return { providerAccountId: affinity.boundAccountId, state: affinity.boundState };
  }
  if (answeredAccountId === affinity.homeAccountId) {
    return { providerAccountId: answeredAccountId, state: 'home' };
  }
  return { providerAccountId: answeredAccountId, state: 'moved' };
}

function rendezvousOrder(
  bindingKey: string,
  accounts: SnapshotProviderAccount[],
): SnapshotProviderAccount[] {
  const scored = accounts.map((account) => ({
    account,
    score: createHash('sha256')
      .update(bindingKey + account.id)
      .digest(),
  }));
  scored.sort((left, right) => Buffer.compare(right.score, left.score));
  return scored.map(({ account }) => account);
}
