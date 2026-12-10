import { z } from 'zod';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import {
  MODEL_ALLOWANCE_NOT_FOUND_MESSAGE,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { ControlPlaneError } from './control-plane-error';
import type { ModelAllowance } from './customer-api-key';

const allowanceColumns = {
  id: apiKeyAllowances.id,
  apiKeyId: apiKeyAllowances.apiKeyId,
  label: apiKeyAllowances.label,
  modelIds: apiKeyAllowances.modelIds,
  modelGroupIds: apiKeyAllowances.modelGroupIds,
  spendLimit: apiKeyAllowances.spendLimit,
  spent: apiKeyAllowances.spent,
  requestRate: apiKeyAllowances.requestRate,
  concurrencyLimit: apiKeyAllowances.concurrencyLimit,
  priority: apiKeyAllowances.priority,
};

export async function modelAllowancesByKey(
  db: Database,
  apiKeyIds: string[],
): Promise<Map<string, ModelAllowance[]>> {
  if (apiKeyIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select(allowanceColumns)
    .from(apiKeyAllowances)
    .where(inArray(apiKeyAllowances.apiKeyId, apiKeyIds))
    .orderBy(asc(apiKeyAllowances.createdAt), asc(apiKeyAllowances.id));
  const byKey = new Map<string, ModelAllowance[]>();
  for (const { apiKeyId, ...allowance } of rows) {
    const allowances = byKey.get(apiKeyId) ?? [];
    allowances.push(allowance);
    byKey.set(apiKeyId, allowances);
  }
  return byKey;
}

export function assertModelAllowanceId(id: string): void {
  if (!z.uuid().safeParse(id).success) {
    throw modelAllowanceNotFound();
  }
}

export async function findModelAllowance(
  db: Database,
  apiKeyId: string,
  id: string,
): Promise<ModelAllowance> {
  assertModelAllowanceId(id);
  const [found] = await db
    .select(allowanceColumns)
    .from(apiKeyAllowances)
    .where(and(eq(apiKeyAllowances.id, id), eq(apiKeyAllowances.apiKeyId, apiKeyId)));
  if (!found) {
    throw modelAllowanceNotFound();
  }
  const { apiKeyId: _apiKeyId, ...allowance } = found;
  return allowance;
}

export function modelAllowanceNotFound(): ControlPlaneError {
  return new ControlPlaneError('NOT_FOUND', MODEL_ALLOWANCE_NOT_FOUND_MESSAGE);
}

export interface LockedCustomerApiKey {
  id: string;
  allowedModelIds: string[];
  allowedModelGroupIds: string[];
}

export async function lockCustomerApiKeyForAllowanceWrite(
  tx: Transaction,
  integrationId: string,
  apiKeyId: string,
): Promise<LockedCustomerApiKey> {
  const [key] = await tx
    .select({
      id: apiKeys.id,
      allowedModelIds: apiKeys.allowedModelIds,
      allowedModelGroupIds: apiKeys.allowedModelGroupIds,
    })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.id, apiKeyId),
        eq(apiKeys.integrationId, integrationId),
        isNull(apiKeys.revokedAt),
      ),
    )
    .for('update');
  if (!key) {
    throw new ControlPlaneError('FAILED_PRECONDITION', MODEL_ALLOWANCE_REVOKED_MESSAGE);
  }
  return key;
}
