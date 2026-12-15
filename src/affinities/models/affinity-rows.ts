import type { PromptCacheTotals, StoredAffinity } from '@/inference/schemas/affinity.schema';
import type { AffinityListQuery } from '@/affinities/schemas/affinity-list-query.schema';
import type { AffinityRow, AffinityRowOwner } from './affinities';

export interface NamedProviderAccount {
  userId: string;
  name: string;
  provider: { id: string; name: string; slug: string };
}

export interface AffinityDirectory {
  apiKeyNames: Map<string, string>;
  userEmails: Map<string, string>;
  integrationNames: Map<string, string>;
  upstreamModelNames: Map<string, string>;
  providerAccounts: Map<string, NamedProviderAccount>;
}

export function affinityRowsOf(
  stored: StoredAffinity[],
  directory: AffinityDirectory,
  filter: AffinityListQuery,
): AffinityRow[] {
  const rows: AffinityRow[] = [];
  for (const affinity of stored) {
    const row = affinityRowOf(affinity, directory);
    if (row && matchesFilter(row, filter)) {
      rows.push(row);
    }
  }
  return rows.sort((left, right) => Date.parse(right.lastUsedAt) - Date.parse(left.lastUsedAt));
}

function affinityRowOf(affinity: StoredAffinity, directory: AffinityDirectory): AffinityRow | null {
  const owner = namedOwnerOf(affinity.owner, directory);
  const upstreamModelName = directory.upstreamModelNames.get(affinity.upstreamModelId);
  const account = directory.providerAccounts.get(affinity.providerAccountId);
  if (!owner || upstreamModelName === undefined || !account) {
    return null;
  }
  return {
    owner,
    userId: account.userId,
    upstreamModel: { id: affinity.upstreamModelId, name: upstreamModelName },
    conversationId: affinity.conversationId,
    provider: account.provider,
    providerAccount: { id: affinity.providerAccountId, name: account.name },
    state: affinity.state,
    lastUsedAt: affinity.lastUsedAt,
    expiresAt: affinity.expiresAt,
    cacheHitRatio: cacheHitRatioOf(affinity.promptCache),
    cacheBroken: affinity.promptCache?.isBroken ?? false,
  };
}

function cacheHitRatioOf(totals: PromptCacheTotals | null): number | null {
  if (totals === null || totals.inputTokens === 0) {
    return null;
  }
  return totals.cacheReadTokens / totals.inputTokens;
}

function namedOwnerOf(
  owner: StoredAffinity['owner'],
  directory: AffinityDirectory,
): AffinityRowOwner | null {
  if (owner.kind === 'playground') {
    const userEmail = directory.userEmails.get(owner.userId);
    return userEmail === undefined ? null : { kind: 'playground', userId: owner.userId, userEmail };
  }
  const apiKeyName = directory.apiKeyNames.get(owner.apiKeyId);
  if (apiKeyName === undefined) {
    return null;
  }
  return {
    kind: 'api-key',
    apiKeyId: owner.apiKeyId,
    apiKeyName,
    customer: owner.customer
      ? {
          integrationId: owner.customer.integrationId,
          integrationName: directory.integrationNames.get(owner.customer.integrationId) ?? null,
          customerId: owner.customer.customerId,
        }
      : null,
  };
}

function matchesFilter(row: AffinityRow, filter: AffinityListQuery): boolean {
  const apiKeyId = row.owner.kind === 'api-key' ? row.owner.apiKeyId : null;
  return (
    (filter.apiKeyId === undefined || filter.apiKeyId === apiKeyId) &&
    (filter.providerId === undefined || filter.providerId === row.provider.id) &&
    (filter.providerAccountId === undefined ||
      filter.providerAccountId === row.providerAccount.id) &&
    (filter.state === undefined || filter.state === row.state)
  );
}
