import { and, desc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  allowsEveryModel,
  type AllowedModels,
  assertModelGroupsExist,
  assertModelsExist,
  findModelIdsInGroups,
} from '@/libs/models/allowed-models';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import type { IntegrationPrincipal } from '@/integrations/models/integration';
import {
  type AllowanceTargets,
  EVERY_MODEL_ALLOWED_MESSAGE,
  UNKNOWN_MODEL_GROUP_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { apiKeyNotFound, ControlPlaneError } from './control-plane-error';
import type { CustomerApiKey } from './customer-api-key';
import { modelAllowancesByKey } from './model-allowances';

const customerApiKeyColumns = {
  id: apiKeys.id,
  keyId: apiKeys.keyId,
  name: apiKeys.name,
  customerId: apiKeys.customerId,
  createdAt: apiKeys.createdAt,
  expiresAt: apiKeys.expiresAt,
  revokedAt: apiKeys.revokedAt,
  allowedModelIds: apiKeys.allowedModelIds,
  directUpstreamAccess: apiKeys.directUpstreamAccess,
  spendLimit: apiKeys.spendLimit,
  spendLimitMode: apiKeys.spendLimitMode,
  spent: apiKeys.spent,
  requestRate: apiKeys.requestRate,
  concurrencyLimit: apiKeys.concurrencyLimit,
};

const NEWEST_KEYS_FIRST = [desc(apiKeys.createdAt), desc(apiKeys.id)];

export async function selectCustomerApiKeys(
  db: Database,
  integrationId: string,
  { where, limit }: { where?: SQL; limit?: number } = {},
): Promise<CustomerApiKey[]> {
  const query = db
    .select(customerApiKeyColumns)
    .from(apiKeys)
    .where(and(eq(apiKeys.integrationId, integrationId), where))
    .orderBy(...NEWEST_KEYS_FIRST);
  const rows = limit === undefined ? await query : await query.limit(limit);
  const keys = rows.map(customerApiKeyOf);
  const allowances = await modelAllowancesByKey(
    db,
    keys.map((key) => key.id),
  );
  return keys.map((key) => ({ ...key, modelAllowances: allowances.get(key.id) ?? [] }));
}

type CustomerApiKeyRow = Omit<CustomerApiKey, 'customerId' | 'modelAllowances'> & {
  customerId: string | null;
};

function customerApiKeyOf(row: CustomerApiKeyRow): Omit<CustomerApiKey, 'modelAllowances'> {
  const { customerId } = row;
  if (customerId === null) {
    throw new Error(`API Key ${row.id} was issued by an Integration but names no Customer`);
  }
  return { ...row, customerId };
}

export async function findCustomerApiKey(
  db: Database,
  integrationId: string,
  id: string,
): Promise<CustomerApiKey> {
  if (!z.uuid().safeParse(id).success) {
    throw apiKeyNotFound();
  }
  const [found] = await selectCustomerApiKeys(db, integrationId, { where: eq(apiKeys.id, id) });
  if (!found) {
    throw apiKeyNotFound();
  }
  return found;
}

export async function findUnrevokedCustomerApiKey(
  db: Database,
  integrationId: string,
  id: string,
  revokedMessage: string,
): Promise<CustomerApiKey> {
  const found = await findCustomerApiKey(db, integrationId, id);
  if (found.revokedAt !== null) {
    throw new ControlPlaneError('FAILED_PRECONDITION', revokedMessage);
  }
  return found;
}

export function assertDirectUpstreamAccessWithinCeiling(
  integration: IntegrationPrincipal,
  directUpstreamAccess: boolean,
): void {
  if (directUpstreamAccess && !integration.hasDirectUpstreamAccess) {
    throw new ControlPlaneError(
      'INVALID_ARGUMENT',
      "The Integration doesn't have Direct Upstream Access, so its keys can't either",
    );
  }
}

export async function assertWithinCeiling(
  db: Database,
  integration: IntegrationPrincipal,
  modelIds: string[],
): Promise<void> {
  const outside = await modelIdsOutsideCeiling(db, integration, modelIds);
  if (outside.length > 0) {
    throw new ControlPlaneError(
      'INVALID_ARGUMENT',
      `Not among the Integration's allowed Models: ${outside.join(', ')}`,
    );
  }
  await assertModelsExist(db, integration.userId, modelIds);
}

export async function assertModelGroupsWithinCeiling(
  db: Database,
  integration: IntegrationPrincipal,
  modelGroupIds: string[],
): Promise<void> {
  const outside = allowsEveryModel(integration)
    ? []
    : modelGroupIds.filter((id) => !integration.allowedModelGroupIds.includes(id));
  if (outside.length > 0) {
    throw new ControlPlaneError(
      'INVALID_ARGUMENT',
      `Not among the Integration's allowed Model Groups: ${outside.join(', ')}`,
    );
  }
  await assertModelGroupsExist(db, integration.userId, modelGroupIds, UNKNOWN_MODEL_GROUP_MESSAGE);
}

export function allowedModelsWithAllowanceGroups(
  allowedModelIds: string[],
  allowanceTargets: AllowanceTargets,
): AllowedModels {
  const allowed: AllowedModels = {
    allowedModelIds,
    allowedModelGroupIds: allowanceTargets.modelGroupIds,
  };
  if (allowanceTargets.modelGroupIds.length > 0 && allowedModelIds.length === 0) {
    throw new ControlPlaneError('FAILED_PRECONDITION', EVERY_MODEL_ALLOWED_MESSAGE);
  }
  return allowed;
}

async function modelIdsOutsideCeiling(
  db: Database,
  integration: IntegrationPrincipal,
  modelIds: string[],
): Promise<string[]> {
  if (allowsEveryModel(integration)) {
    return [];
  }
  const ceiling = new Set([
    ...integration.allowedModelIds,
    ...(await findModelIdsInGroups(db, integration.allowedModelGroupIds)),
  ]);
  return modelIds.filter((id) => !ceiling.has(id));
}
