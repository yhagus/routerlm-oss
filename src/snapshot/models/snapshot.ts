import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import type { z } from 'zod';
import type { KeyCustomer, ModelAllowanceLimits } from '@/api-keys/models/api-key';
import type { StoredProviderQuirks } from '@/catalog/schemas/catalog.schema';
import type {
  AuthStyle,
  Capability,
  ModelKind,
  ParameterPolicy,
  ServiceTierValues,
  SpendLimitMode,
  TierPrices,
  UpstreamProtocol,
} from '@/db/schemas';
import type { ModelReasoning, ServiceTier } from '@/inference/models/internal-format';
import type { WindowPricesHours } from '@/pricing-windows/models/pricing-window-activity';
import type { UpstreamModelPrices, UpstreamModelUnitPrices } from '@/usage/models/usage-job';

export interface SnapshotApiKey {
  id: string;
  userId: string;
  name: string;
  hash: string;
  expiresAt: Date | null;
  allowedModelIds: string[];
  allowedModelGroupIds: string[];
  hasDirectUpstreamAccess: boolean;
  customer: KeyCustomer | null;
  spendLimit: number | null;
  spendLimitMode: SpendLimitMode;
  requestRate: number | null;
  concurrencyLimit: number | null;
  hasResponseCache: boolean;
  modelAllowances: ModelAllowanceLimits[];
}

export type SnapshotCredential =
  | { kind: 'api-key'; encryptedKey: string }
  | { kind: 'oauth-login' };

export interface SnapshotProviderAccount {
  id: string;
  userId: string;
  name: string;
  credential: SnapshotCredential;
  priority: number;
  isEnabled: boolean;
  plan: string | null;
  paysBeyondPlan: boolean;
  concurrencyLimit: number | null;
}

export interface SnapshotEndpoint {
  kind: ModelKind;
  protocol: UpstreamProtocol;
  baseUrl: string;
}

export interface SnapshotProvider {
  id: string;
  userId: string | null;
  slug: string;
  name: string;
  endpoints: SnapshotEndpoint[];
  authStyle: AuthStyle;
  quirks: z.ZodSafeParseResult<StoredProviderQuirks>;
  serviceTierValues: ServiceTierValues;
  isUsable: boolean;
  isRefusedForTermsRisk: boolean;
  providerAccounts: SnapshotProviderAccount[];
}

export function validQuirksOf(provider: SnapshotProvider): StoredProviderQuirks {
  if (!provider.quirks.success) {
    throw provider.quirks.error;
  }
  return provider.quirks.data;
}

export interface SnapshotPricingWindow extends WindowPricesHours {
  name: string;
  windowPrices: UpstreamModelPrices;
}

export interface SnapshotUpstreamModel {
  id: string;
  userId: string | null;
  upstreamModelId: string;
  kind: ModelKind;
  protocols: UpstreamProtocol[];
  capabilities: Capability[];
  contextSize: number | null;
  maxOutputTokens: number | null;
  connectTimeoutMs: number | null;
  firstTokenTimeoutMs: number | null;
  totalTimeoutMs: number | null;
  inputPrice: number | null;
  outputPrice: number | null;
  cacheReadPrice: number | null;
  cacheWritePrice: number | null;
  serviceTiers: ServiceTier[];
  tierPrices: Partial<Record<ServiceTier, TierPrices>>;
  pricingWindows: SnapshotPricingWindow[];
  unitPrices: UpstreamModelUnitPrices;
  sizes: string[] | null;
  maxInputImages: number | null;
  resolutions: string[] | null;
  minDurationSeconds: number | null;
  maxDurationSeconds: number | null;
  reasoning: ModelReasoning | null;
  planCoverage: string[] | null;
  isEnabled: boolean;
  createdAt: Date;
  provider: SnapshotProvider;
}

export interface SnapshotRoute {
  id: string;
  priority: number;
  isEnabled: boolean;
  parameterPolicyOverride: ParameterPolicy | null;
  connectTimeoutMs: number | null;
  firstTokenTimeoutMs: number | null;
  totalTimeoutMs: number | null;
  upstreamModel: SnapshotUpstreamModel;
}

export function isUpstreamModelUsable(upstreamModel: SnapshotUpstreamModel): boolean {
  return upstreamModel.isEnabled && upstreamModel.provider.isUsable;
}

export function isVisibleTo(entry: { userId: string | null }, ownerUserId: string): boolean {
  return entry.userId === null || entry.userId === ownerUserId;
}

export function providerAccountsOf(
  upstreamModel: SnapshotUpstreamModel,
  ownerUserId: string,
): SnapshotProviderAccount[] {
  return upstreamModel.provider.providerAccounts.filter(
    (account) => account.userId === ownerUserId,
  );
}

export function isUpstreamModelReachableDirectly(
  upstreamModel: SnapshotUpstreamModel,
  ownerUserId: string,
): boolean {
  return (
    isUpstreamModelUsable(upstreamModel) &&
    isVisibleTo(upstreamModel, ownerUserId) &&
    providerAccountsOf(upstreamModel, ownerUserId).some((account) => account.isEnabled)
  );
}

export function standardPricesOf(upstreamModel: SnapshotUpstreamModel): UpstreamModelPrices {
  const { inputPrice, outputPrice, cacheReadPrice, cacheWritePrice } = upstreamModel;
  return { inputPrice, outputPrice, cacheReadPrice, cacheWritePrice };
}

export function isRouteUsable(route: SnapshotRoute): boolean {
  return route.isEnabled && isUpstreamModelUsable(route.upstreamModel);
}

export interface SnapshotModel {
  id: string;
  userId: string;
  name: string;
  kind: ModelKind;
  isEnabled: boolean;
  parameterPolicy: ParameterPolicy;
  hasAutomaticCacheBreakpoints: boolean;
  createdAt: Date;
  groupIds: string[];
  groupSlugs: string[];
  personaPrefixes: Record<string, string[]>;
  routes: SnapshotRoute[];
}

export interface Snapshot {
  apiKeysByKeyId: ReadonlyMap<string, SnapshotApiKey>;
  modelsByOwnerId: ReadonlyMap<string, ReadonlyMap<string, SnapshotModel>>;
  upstreamModelsById: ReadonlyMap<string, SnapshotUpstreamModel>;
  upstreamModelsByProviderId: ReadonlyMap<string, readonly SnapshotUpstreamModel[]>;
  providersBySlug: ReadonlyMap<string, readonly SnapshotProvider[]>;
  allowsPrivateUpstreams: boolean;
  identifiesGatewayUpstream: boolean;
  capturesPrompts: boolean;
  affinityIdleMinutes: number;
  affinityGraceSeconds: number;
  responseCacheTtlSeconds: number;
  concurrencyWaitSeconds: number;
}

export const EMPTY_SNAPSHOT: Snapshot = {
  apiKeysByKeyId: new Map(),
  modelsByOwnerId: new Map(),
  upstreamModelsById: new Map(),
  upstreamModelsByProviderId: new Map(),
  providersBySlug: new Map(),
  allowsPrivateUpstreams: false,
  identifiesGatewayUpstream: SETTING_DEFINITIONS.identifyGatewayUpstream.default,
  capturesPrompts: SETTING_DEFINITIONS.captureRequestPrompts.default,
  affinityIdleMinutes: SETTING_DEFINITIONS.affinityIdleMinutes.default,
  affinityGraceSeconds: SETTING_DEFINITIONS.affinityGraceSeconds.default,
  responseCacheTtlSeconds: SETTING_DEFINITIONS.responseCacheTtlSeconds.default,
  concurrencyWaitSeconds: SETTING_DEFINITIONS.concurrencyWaitSeconds.default,
};

const NO_MODELS: ReadonlyMap<string, SnapshotModel> = new Map();

export function modelsOwnedBy(
  snapshot: Snapshot,
  ownerUserId: string,
): ReadonlyMap<string, SnapshotModel> {
  return snapshot.modelsByOwnerId.get(ownerUserId) ?? NO_MODELS;
}

export function allModelsOf(snapshot: Snapshot): SnapshotModel[] {
  return [...snapshot.modelsByOwnerId.values()].flatMap((models) => [...models.values()]);
}

export function visibleProviderBySlug(
  snapshot: Snapshot,
  slug: string,
  ownerUserId: string,
): SnapshotProvider | undefined {
  return ownEntryFirst(snapshot.providersBySlug.get(slug) ?? [], ownerUserId);
}

export function visibleUpstreamModelOfProvider(
  snapshot: Snapshot,
  providerId: string,
  upstreamModelId: string,
  ownerUserId: string,
): SnapshotUpstreamModel | undefined {
  const named = (snapshot.upstreamModelsByProviderId.get(providerId) ?? []).filter(
    (upstreamModel) => upstreamModel.upstreamModelId === upstreamModelId,
  );
  return ownEntryFirst(named, ownerUserId);
}

function ownEntryFirst<Entry extends { userId: string | null }>(
  entries: readonly Entry[],
  ownerUserId: string,
): Entry | undefined {
  return (
    entries.find((entry) => entry.userId === ownerUserId) ??
    entries.find((entry) => entry.userId === null)
  );
}
