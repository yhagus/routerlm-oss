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
}

export interface ModelAllowanceLimits {
  id: string;
  label: string | null;
  modelIds: string[];
  modelGroupIds: string[];
  spendLimit: number | null;
  requestRate: number | null;
  concurrencyLimit: number | null;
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

export function allowanceForModel(
  principal: ApiKeyPrincipal,
  model: GroupedModel,
): ModelAllowanceLimits | null {
  const direct = principal.modelAllowances.find((allowance) =>
    allowance.modelIds.includes(model.id),
  );
  if (direct) {
    return direct;
  }
  return (
    principal.modelAllowances.find((allowance) =>
      allowance.modelGroupIds.some((groupId) => model.groupIds.includes(groupId)),
    ) ?? null
  );
}
