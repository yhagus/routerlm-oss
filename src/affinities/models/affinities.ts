import type { AffinityState } from '@/inference/schemas/affinity.schema';

export type AffinityRowOwner =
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

export interface AffinityRow {
  userId: string;
  owner: AffinityRowOwner;
  upstreamModel: { id: string; name: string };
  conversationId: string | null;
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
  affinities: AffinityRow[];
}
