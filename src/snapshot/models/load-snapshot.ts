import { and, asc, eq, isNull, or } from 'drizzle-orm';
import { storedProviderQuirksSchema } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import {
  type AttachedPricingWindowRow,
  selectAttachedPricingWindows,
} from '@/pricing-windows/models/upstream-model-pricing-windows';
import { personaPrefixes } from '@/routing/models/persona';
import { planOf } from '@/upstream/models/plan-choice';
import {
  apiKeyAllowances,
  apiKeys,
  type CredentialKind,
  integrations,
  modelGroupMembers,
  modelGroups,
  modelPersonas,
  models,
  pricingWindows,
  providerAccounts,
  providers,
  routes,
  upstreamModels,
} from '@/db/schemas';
import type {
  Snapshot,
  SnapshotApiKey,
  SnapshotCredential,
  SnapshotModel,
  SnapshotPricingWindow,
  SnapshotProvider,
  SnapshotProviderAccount,
  SnapshotUpstreamModel,
} from './snapshot';
import { providerIsUsable } from './provider-usability';

export interface SnapshotSettings {
  allowsTermsRiskProviders: boolean;
  allowsPrivateUpstreams: boolean;
  identifiesGatewayUpstream: boolean;
  capturesPrompts: boolean;
  affinityIdleMinutes: number;
  affinityGraceSeconds: number;
  responseCacheTtlSeconds: number;
  concurrencyWaitSeconds: number;
}

export async function loadSnapshot(
  db: Database,
  {
    allowsTermsRiskProviders,
    allowsPrivateUpstreams,
    identifiesGatewayUpstream,
    capturesPrompts,
    affinityIdleMinutes,
    affinityGraceSeconds,
    responseCacheTtlSeconds,
    concurrencyWaitSeconds,
  }: SnapshotSettings,
): Promise<Snapshot> {
  const [
    keyRows,
    allowanceRows,
    providerRows,
    accountRows,
    upstreamModelRows,
    pricingWindowRows,
    modelRows,
    modelGroupRows,
    membershipRows,
    routeRows,
  ] = await Promise.all([
    db
      .select({
        id: apiKeys.id,
        userId: apiKeys.userId,
        name: apiKeys.name,
        keyId: apiKeys.keyId,
        hash: apiKeys.hash,
        expiresAt: apiKeys.expiresAt,
        allowedModelIds: apiKeys.allowedModelIds,
        allowedModelGroupIds: apiKeys.allowedModelGroupIds,
        hasDirectUpstreamAccess: apiKeys.directUpstreamAccess,
        spendLimit: apiKeys.spendLimit,
        spendLimitMode: apiKeys.spendLimitMode,
        requestRate: apiKeys.requestRate,
        concurrencyLimit: apiKeys.concurrencyLimit,
        hasResponseCache: apiKeys.responseCache,
        customerId: apiKeys.customerId,
        integrationId: integrations.id,
        integrationName: integrations.name,
        integrationAllowedModelIds: integrations.allowedModelIds,
        integrationAllowedModelGroupIds: integrations.allowedModelGroupIds,
        integrationHasDirectUpstreamAccess: integrations.directUpstreamAccess,
      })
      .from(apiKeys)
      .leftJoin(integrations, eq(apiKeys.integrationId, integrations.id))
      .where(
        and(
          isNull(apiKeys.revokedAt),
          or(isNull(apiKeys.integrationId), isNull(integrations.disabledAt)),
        ),
      ),
    db
      .select({
        apiKeyId: apiKeyAllowances.apiKeyId,
        id: apiKeyAllowances.id,
        label: apiKeyAllowances.label,
        modelIds: apiKeyAllowances.modelIds,
        modelGroupIds: apiKeyAllowances.modelGroupIds,
        spendLimit: apiKeyAllowances.spendLimit,
        requestRate: apiKeyAllowances.requestRate,
        concurrencyLimit: apiKeyAllowances.concurrencyLimit,
        priority: apiKeyAllowances.priority,
      })
      .from(apiKeyAllowances)
      .orderBy(asc(apiKeyAllowances.createdAt), asc(apiKeyAllowances.id)),
    db.select().from(providers),
    db
      .select()
      .from(providerAccounts)
      .orderBy(asc(providerAccounts.priority), asc(providerAccounts.createdAt)),
    db.select().from(upstreamModels),
    selectAttachedPricingWindows(db, eq(pricingWindows.isEnabled, true)),
    db
      .select({ model: models, instructions: modelPersonas.instructions })
      .from(models)
      .leftJoin(modelPersonas, eq(models.selectedPersonaId, modelPersonas.id)),
    db
      .select({ id: modelGroups.id, name: modelGroups.name, slug: modelGroups.slug })
      .from(modelGroups),
    db.select().from(modelGroupMembers),
    db.select().from(routes).orderBy(asc(routes.priority), asc(routes.createdAt)),
  ]);

  const allowancesByKeyId = groupBy(allowanceRows, (allowance) => allowance.apiKeyId);
  const apiKeysByKeyId = new Map<string, SnapshotApiKey>(
    keyRows.map((row) => [row.keyId, snapshotApiKeyOf(row, allowancesByKeyId.get(row.id) ?? [])]),
  );

  const accountsByProviderId = groupBy(accountRows, (account) => account.providerId);
  const providersById = new Map<string, SnapshotProvider>(
    providerRows.map((provider) => [
      provider.id,
      {
        id: provider.id,
        userId: provider.userId,
        slug: provider.slug,
        name: provider.name,
        endpoints: provider.endpoints,
        authStyle: provider.authStyle,
        quirks: storedProviderQuirksSchema.safeParse(provider.quirks),
        serviceTierValues: provider.serviceTierValues,
        isUsable: providerIsUsable(provider, allowsTermsRiskProviders),
        isRefusedForTermsRisk: provider.termsRisk && !allowsTermsRiskProviders,
        providerAccounts: (accountsByProviderId.get(provider.id) ?? []).flatMap(
          (account): SnapshotProviderAccount[] => {
            const credential = snapshotCredentialOf(account);
            if (credential === null) return [];
            return [
              {
                id: account.id,
                userId: account.userId,
                name: account.name,
                credential,
                priority: account.priority,
                isEnabled: account.isEnabled,
                plan: planOf(account),
                paysBeyondPlan: account.paysBeyondPlan,
                concurrencyLimit:
                  account.concurrencyLimit ?? (account.warmUp ? Number.MAX_SAFE_INTEGER : null),
              },
            ];
          },
        ),
      },
    ]),
  );

  const pricingWindowsByUpstreamModelId = groupBy(
    pricingWindowRows,
    (pricingWindow) => pricingWindow.upstreamModelId,
  );

  const upstreamModelsById = new Map<string, SnapshotUpstreamModel>();
  for (const upstreamModel of upstreamModelRows) {
    const provider = providersById.get(upstreamModel.providerId);
    if (provider) {
      upstreamModelsById.set(upstreamModel.id, {
        id: upstreamModel.id,
        userId: upstreamModel.userId,
        upstreamModelId: upstreamModel.upstreamModelId,
        kind: upstreamModel.kind,
        protocols: upstreamModel.protocols,
        capabilities: upstreamModel.capabilities,
        contextSize: upstreamModel.contextSize,
        maxOutputTokens: upstreamModel.maxOutputTokens,
        connectTimeoutMs: upstreamModel.connectTimeoutMs,
        firstTokenTimeoutMs: upstreamModel.firstTokenTimeoutMs,
        totalTimeoutMs: upstreamModel.totalTimeoutMs,
        inputPrice: upstreamModel.inputPrice,
        outputPrice: upstreamModel.outputPrice,
        cacheReadPrice: upstreamModel.cacheReadPrice,
        cacheWritePrice: upstreamModel.cacheWritePrice,
        serviceTiers: upstreamModel.serviceTiers,
        tierPrices: upstreamModel.tierPrices,
        pricingWindows: (pricingWindowsByUpstreamModelId.get(upstreamModel.id) ?? []).map(
          snapshotPricingWindowOf,
        ),
        unitPrices: {
          pricePerImage: upstreamModel.pricePerImage,
          pricePerImageBySize: upstreamModel.pricePerImageBySize,
          pricePerInputImage: upstreamModel.pricePerInputImage,
          pricePerSecondByResolution: upstreamModel.pricePerSecondByResolution,
          pricePerMillionCharacters: upstreamModel.pricePerMillionCharacters,
          pricePerAudioSecond: upstreamModel.pricePerAudioSecond,
        },
        sizes: upstreamModel.sizes,
        maxInputImages: upstreamModel.maxInputImages,
        resolutions: upstreamModel.resolutions,
        minDurationSeconds: upstreamModel.minDurationSeconds,
        maxDurationSeconds: upstreamModel.maxDurationSeconds,
        reasoning: upstreamModel.reasoning,
        planCoverage: upstreamModel.planCoverage,
        isEnabled: upstreamModel.isEnabled,
        createdAt: upstreamModel.createdAt,
        provider,
      });
    }
  }

  const upstreamModelsByProviderId = groupBy(
    [...upstreamModelsById.values()],
    (upstreamModel) => upstreamModel.provider.id,
  );
  const providersBySlug = groupBy([...providersById.values()], (provider) => provider.slug);

  const routesByModelId = groupBy(routeRows, (route) => route.modelId);
  const groupsById = new Map(modelGroupRows.map((group) => [group.id, group]));
  const membershipsByModelId = groupBy(membershipRows, (membership) => membership.modelId);
  const modelsByOwnerId = new Map<string, Map<string, SnapshotModel>>();
  for (const { model, instructions } of modelRows) {
    const modelRoutes = (routesByModelId.get(model.id) ?? []).flatMap((route) => {
      const upstreamModel = upstreamModelsById.get(route.upstreamModelId);
      if (!upstreamModel || upstreamModel.kind !== model.kind) {
        return [];
      }
      return [
        {
          id: route.id,
          priority: route.priority,
          isEnabled: route.isEnabled,
          parameterPolicyOverride: route.parameterPolicyOverride,
          connectTimeoutMs: route.connectTimeoutMs,
          firstTokenTimeoutMs: route.firstTokenTimeoutMs,
          totalTimeoutMs: route.totalTimeoutMs,
          upstreamModel,
        },
      ];
    });
    const ownersModels = modelsByOwnerId.get(model.userId) ?? new Map<string, SnapshotModel>();
    modelsByOwnerId.set(model.userId, ownersModels);
    const groupIds = (membershipsByModelId.get(model.id) ?? []).map(
      ({ modelGroupId }) => modelGroupId,
    );
    const groups = groupIds.flatMap((id) => groupsById.get(id) ?? []);
    ownersModels.set(model.name, {
      id: model.id,
      userId: model.userId,
      name: model.name,
      kind: model.kind,
      isEnabled: model.isEnabled,
      parameterPolicy: model.parameterPolicy,
      hasAutomaticCacheBreakpoints: model.hasAutomaticCacheBreakpoints,
      createdAt: model.createdAt,
      groupIds,
      groupSlugs: groups.map((group) => group.slug).sort(),
      personaPrefixes:
        model.kind === 'chat' && model.personaEnabled
          ? personaPrefixes(model.name, groups, instructions ?? undefined)
          : {},
      routes: modelRoutes,
    });
  }

  return {
    apiKeysByKeyId,
    modelsByOwnerId,
    upstreamModelsById,
    upstreamModelsByProviderId,
    providersBySlug,
    allowsPrivateUpstreams,
    identifiesGatewayUpstream,
    capturesPrompts,
    affinityIdleMinutes,
    affinityGraceSeconds,
    responseCacheTtlSeconds,
    concurrencyWaitSeconds,
  };
}

function snapshotApiKeyOf(
  row: {
    id: string;
    userId: string;
    name: string;
    hash: string;
    expiresAt: Date | null;
    allowedModelIds: string[];
    allowedModelGroupIds: string[];
    hasDirectUpstreamAccess: boolean;
    spendLimit: number | null;
    spendLimitMode: SnapshotApiKey['spendLimitMode'];
    requestRate: number | null;
    concurrencyLimit: number | null;
    hasResponseCache: boolean;
    customerId: string | null;
    integrationId: string | null;
    integrationName: string | null;
    integrationAllowedModelIds: string[] | null;
    integrationAllowedModelGroupIds: string[] | null;
    integrationHasDirectUpstreamAccess: boolean | null;
  },
  modelAllowances: SnapshotApiKey['modelAllowances'],
): SnapshotApiKey {
  const {
    customerId,
    integrationId,
    integrationName,
    integrationAllowedModelIds,
    integrationAllowedModelGroupIds,
    integrationHasDirectUpstreamAccess,
    ...key
  } = row;
  const isIssuedByIntegration =
    integrationId !== null && integrationName !== null && customerId !== null;
  return {
    ...key,
    modelAllowances,
    customer: isIssuedByIntegration
      ? {
          integrationId,
          integrationName,
          integrationAllowance: {
            allowedModelIds: integrationAllowedModelIds ?? [],
            allowedModelGroupIds: integrationAllowedModelGroupIds ?? [],
          },
          integrationHasDirectUpstreamAccess: integrationHasDirectUpstreamAccess ?? false,
          customerId,
        }
      : null,
  };
}

function snapshotCredentialOf(account: {
  credentialKind: CredentialKind;
  encryptedKey: string | null;
}): SnapshotCredential | null {
  if (account.credentialKind === 'oauth-login') {
    return { kind: 'oauth-login' };
  }
  if (account.encryptedKey === null) {
    return null;
  }
  return { kind: 'api-key', encryptedKey: account.encryptedKey };
}

function snapshotPricingWindowOf(row: AttachedPricingWindowRow): SnapshotPricingWindow {
  return {
    name: row.name,
    timeZone: row.timeZone,
    ranges: row.ranges,
    isEnabled: row.isEnabled,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    windowPrices: {
      inputPrice: row.inputPrice,
      outputPrice: row.outputPrice,
      cacheReadPrice: row.cacheReadPrice,
      cacheWritePrice: row.cacheWritePrice,
    },
  };
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }
  return groups;
}
