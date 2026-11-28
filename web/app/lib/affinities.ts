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
  owner: AffinityOwner;
  upstreamModel: { id: string; name: string };
  provider: { id: string; name: string; slug: string };
  providerAccount: { id: string; name: string };
  state: AffinityState;
  lastUsedAt: string;
  expiresAt: string;
}

export interface AffinityList {
  available: boolean;
  affinities: Affinity[];
}

export const AFFINITIES_PATH = '/affinities';

export function affinityId(affinity: Affinity): string {
  const owner =
    affinity.owner.kind === 'api-key'
      ? `api-key:${affinity.owner.apiKeyId}`
      : `playground:${affinity.owner.userId}`;
  return `${owner}:${affinity.upstreamModel.id}`;
}

export function ownerSearchText(owner: AffinityOwner): string {
  if (owner.kind === 'playground') return playgroundCallerLabel(owner.userEmail);
  return owner.customer ? `${owner.apiKeyName} ${customerLabel(owner.customer)}` : owner.apiKeyName;
}
