import type { SpendLimitMode } from '@/db/schemas';
import {
  allowsModel,
  EVERY_MODEL,
  type GroupedModel,
  type AllowedModels,
} from '@/libs/models/allowed-models';

export interface ModelChoice {
  id: string;
  name: string;
  displayName: string | null;
}

export interface AllowedModel {
  id: string;
  name: string | null;
}

export interface AllowedModelGroup {
  id: string;
  name: string | null;
}

export interface ModelAllowanceSummary {
  id: string;
  label: string | null;
  models: AllowedModel[];
  modelGroups: AllowedModelGroup[];
  spendLimit: number | null;
  spent: number;
  requestRate: number | null;
  concurrencyLimit: number | null;
  priority: number | null;
}

export interface ModelAllowanceLimits {
  id: string;
  label: string | null;
  modelIds: string[];
  modelGroupIds: string[];
  spendLimit: number | null;
  requestRate: number | null;
  concurrencyLimit: number | null;
  priority: number | null;
}

export const API_KEY_CIPHER_PURPOSE = 'api-key';

export interface ApiKeySummary {
  id: string;
  name: string;
  keyId: string;
  createdBy: { id: string; email: string } | null;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  allowedModels: AllowedModel[];
  allowedModelGroups: AllowedModelGroup[];
  directUpstreamAccess: boolean;
  isCopyable: boolean;
  lastRotatedAt: Date | null;
  integration: { id: string; name: string } | null;
  customerId: string | null;
  spendLimit: number | null;
  spendLimitMode: SpendLimitMode;
  spent: number;
  requestRate: number | null;
  concurrencyLimit: number | null;
  responseCache: boolean;
  modelAllowances: ModelAllowanceSummary[];
}

export interface ApiKeyRotation {
  id: string;
  rotatedAt: Date;
  rotatedBy: { id: string; email: string } | null;
  previousKeyId: string;
  newKeyId: string;
}

export interface CreatedApiKey extends ApiKeySummary {
  key: string;
}

export interface KeyCustomer {
  integrationId: string;
  integrationName: string;
  integrationAllowance: AllowedModels;
  integrationHasDirectUpstreamAccess: boolean;
  customerId: string;
}

export interface ApiKeyPrincipal extends AllowedModels {
  apiKeyId: string;
  userId: string;
  apiKeyName: string;
  hasDirectUpstreamAccess: boolean;
  customer: KeyCustomer | null;
  spendLimit: number | null;
  spendLimitMode: SpendLimitMode;
  requestRate: number | null;
  concurrencyLimit: number | null;
  hasResponseCache: boolean;
  modelAllowances: ModelAllowanceLimits[];
}

export function mayUseModel(principal: ApiKeyPrincipal, model: GroupedModel): boolean {
  const ceiling = principal.customer?.integrationAllowance ?? EVERY_MODEL;
  return allowsModel(principal, model) && allowsModel(ceiling, model);
}

export function mayUseUpstreamModels(principal: ApiKeyPrincipal): boolean {
  const integrationAllows = principal.customer?.integrationHasDirectUpstreamAccess ?? true;
  return principal.hasDirectUpstreamAccess && integrationAllows;
}

interface AllowanceMatch {
  allowance: ModelAllowanceLimits;
  isDirect: boolean;
  coveredEntries: number;
  creationRank: number;
}

export function allowancesForModel(
  principal: ApiKeyPrincipal,
  model: GroupedModel,
): ModelAllowanceLimits[] {
  return principal.modelAllowances
    .map((allowance, creationRank) => matchOf(allowance, model, creationRank))
    .filter((match) => match !== null)
    .sort(compareSpecificity)
    .map((match) => match.allowance);
}

function matchOf(
  allowance: ModelAllowanceLimits,
  model: GroupedModel,
  creationRank: number,
): AllowanceMatch | null {
  if (allowance.modelIds.includes(model.id)) {
    return { allowance, isDirect: true, coveredEntries: allowance.modelIds.length, creationRank };
  }
  if (allowance.modelGroupIds.some((groupId) => model.groupIds.includes(groupId))) {
    return {
      allowance,
      isDirect: false,
      coveredEntries: allowance.modelGroupIds.length,
      creationRank,
    };
  }
  return null;
}

function compareSpecificity(first: AllowanceMatch, second: AllowanceMatch): number {
  if (first.isDirect !== second.isDirect) {
    return first.isDirect ? -1 : 1;
  }
  if (first.coveredEntries !== second.coveredEntries) {
    return first.coveredEntries - second.coveredEntries;
  }
  const byPriority = comparePriorities(first.allowance.priority, second.allowance.priority);
  if (byPriority !== 0) {
    return byPriority;
  }
  return first.creationRank - second.creationRank;
}

function comparePriorities(first: number | null, second: number | null): number {
  if (first === second) {
    return 0;
  }
  if (first === null) {
    return 1;
  }
  if (second === null) {
    return -1;
  }
  return first - second;
}
