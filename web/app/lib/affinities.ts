import { customerLabel, playgroundCallerLabel } from '~/lib/waitingRequests';

export const AFFINITY_STATES = ['home', 'moved'] as const;
export type AffinityState = (typeof AFFINITY_STATES)[number];

export const AFFINITY_STATE_LABELS: Record<AffinityState, string> = {
  home: 'Home',
  moved: 'Moved',
};

export const AFFINITY_STATE_BADGES: Record<AffinityState, string> = {
  home: 'status-badge--good',
  moved: 'status-badge--warn',
};

export type AffinityOwner =
  | {
      kind: 'api-key';
      apiKeyId: string;
      apiKeyName: string;
      customer: {
        integrationId: string;
        integrationName: string | null;
        customerId: string;
      } | null;
    }
  | { kind: 'playground'; userId: string; userEmail: string };

export interface Affinity {
  userId: string;
  owner: AffinityOwner;
  conversationId: string | null;
  upstreamModel: { id: string; name: string };
  provider: { id: string; name: string; slug: string };
  providerAccount: { id: string; name: string };
  state: AffinityState;
  lastUsedAt: string;
  expiresAt: string;
  cacheHitRatio: number | null;
  cacheBroken: boolean;
}

export interface AffinityList {
  available: boolean;
  affinities: Affinity[];
}

export const BROKEN_CACHE_HINT =
  'Cache reads stopped after the Conversation was warm. The client likely changed the start of what it sends.';

export const AFFINITIES_PATH = '/affinities';

function ownerKey(owner: AffinityOwner): string {
  return owner.kind === 'api-key' ? `api-key:${owner.apiKeyId}` : `playground:${owner.userId}`;
}

export function affinityId(affinity: Affinity): string {
  return `${ownerKey(affinity.owner)}:${affinity.upstreamModel.id}:${affinity.conversationId ?? 'media'}`;
}

export function ownerLabel(owner: AffinityOwner): string {
  return owner.kind === 'api-key' ? owner.apiKeyName : playgroundCallerLabel(owner.userEmail);
}

export interface OwnerConversationCount {
  userId: string;
  key: string;
  label: string;
  count: number;
}

export function conversationCountsByOwner(affinities: Affinity[]): OwnerConversationCount[] {
  const counts = new Map<string, OwnerConversationCount>();
  for (const affinity of affinities) {
    if (affinity.conversationId === null) continue;
    const key = ownerKey(affinity.owner);
    const entry = counts.get(key) ?? {
      key,
      userId: affinity.userId,
      label: ownerLabel(affinity.owner),
      count: 0,
    };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()].sort(
    (left, right) => right.count - left.count || left.label.localeCompare(right.label),
  );
}

export function ownerSearchText(owner: AffinityOwner): string {
  if (owner.kind === 'playground') return playgroundCallerLabel(owner.userEmail);
  return owner.customer ? `${owner.apiKeyName} ${customerLabel(owner.customer)}` : owner.apiKeyName;
}
