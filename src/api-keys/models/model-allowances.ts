import { BadRequestException, ConflictException } from '@nestjs/common';
import { and, count, eq, isNull, ne } from 'drizzle-orm';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import { MAX_MODEL_ALLOWANCES } from '@/api-keys/schemas/api-key.schema';
import { assertUserOwnsKey } from './find-unrevoked-api-key';

export const MODEL_ALLOWANCE_REVOKED_MESSAGE = "A revoked API Key can't be changed.";
export const MODEL_ALLOWANCE_NOT_FOUND_MESSAGE = 'Model Allowance not found';
export const MODEL_NOT_ALLOWED_MESSAGE =
  "A Model Allowance can only hold Models listed in the API Key's Allowed Models.";
export const MODEL_ALREADY_HELD_MESSAGE =
  'That Model is already in another Model Allowance of this API Key.';
export const HELD_MODEL_REMOVED_MESSAGE =
  "A Model held by a Model Allowance can't be removed from the API Key's Allowed Models.";
export const EVERY_MODEL_ALLOWED_MESSAGE =
  "Models can't be added to an API Key that allows every Model. List its Allowed Models first.";
export const TOO_MANY_MODEL_ALLOWANCES_MESSAGE = `An API Key can have at most ${MAX_MODEL_ALLOWANCES} Model Allowances.`;

export interface LockedApiKey {
  id: string;
  integrationId: string | null;
  allowedModelIds: string[];
  allowedModelGroupIds: string[];
}

export type KeyAllowedModels = Pick<
  LockedApiKey,
  'id' | 'allowedModelIds' | 'allowedModelGroupIds'
>;

export function assertModelsAllowedToKey(allowedModelIds: string[], modelIds: string[]): void {
  if (modelIds.some((id) => !allowedModelIds.includes(id))) {
    throw new BadRequestException(MODEL_NOT_ALLOWED_MESSAGE);
  }
}

export async function appendToAllowedModels(
  tx: Transaction,
  key: KeyAllowedModels,
  modelIds: string[],
): Promise<string[]> {
  if (key.allowedModelIds.length === 0 && key.allowedModelGroupIds.length === 0) {
    throw new ConflictException(EVERY_MODEL_ALLOWED_MESSAGE);
  }
  const missing = modelIds.filter((id) => !key.allowedModelIds.includes(id));
  if (missing.length === 0) {
    return key.allowedModelIds;
  }
  const allowedModelIds = [...key.allowedModelIds, ...missing];
  await tx.update(apiKeys).set({ allowedModelIds }).where(eq(apiKeys.id, key.id));
  return allowedModelIds;
}

export function assertNoOverlapInList(allowances: { modelIds: string[] }[]): void {
  const seen = new Set<string>();
  for (const allowance of allowances) {
    for (const modelId of allowance.modelIds) {
      if (seen.has(modelId)) {
        throw new BadRequestException(MODEL_ALREADY_HELD_MESSAGE);
      }
      seen.add(modelId);
    }
  }
}

export function assertWithinModelAllowanceCount(total: number): void {
  if (total > MAX_MODEL_ALLOWANCES) {
    throw new BadRequestException(TOO_MANY_MODEL_ALLOWANCES_MESSAGE);
  }
}

export async function lockKeyForAllowanceWrite(
  tx: Transaction,
  apiKeyId: string,
): Promise<LockedApiKey> {
  const [key] = await tx
    .select({
      id: apiKeys.id,
      integrationId: apiKeys.integrationId,
      allowedModelIds: apiKeys.allowedModelIds,
      allowedModelGroupIds: apiKeys.allowedModelGroupIds,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.id, apiKeyId), isNull(apiKeys.revokedAt)))
    .for('update');
  if (!key) {
    throw new ConflictException(MODEL_ALLOWANCE_REVOKED_MESSAGE);
  }
  assertUserOwnsKey(key);
  return key;
}

export async function assertUnderModelAllowanceLimit(
  db: Database | Transaction,
  apiKeyId: string,
): Promise<void> {
  const [row] = await db
    .select({ total: count() })
    .from(apiKeyAllowances)
    .where(eq(apiKeyAllowances.apiKeyId, apiKeyId));
  if ((row?.total ?? 0) >= MAX_MODEL_ALLOWANCES) {
    throw new BadRequestException(TOO_MANY_MODEL_ALLOWANCES_MESSAGE);
  }
}

export async function assertNoOverlap(
  db: Database | Transaction,
  apiKeyId: string,
  modelIds: string[],
  exceptAllowanceId?: string,
): Promise<void> {
  const rows = await db
    .select({ id: apiKeyAllowances.id, modelIds: apiKeyAllowances.modelIds })
    .from(apiKeyAllowances)
    .where(
      and(
        eq(apiKeyAllowances.apiKeyId, apiKeyId),
        exceptAllowanceId === undefined ? undefined : ne(apiKeyAllowances.id, exceptAllowanceId),
      ),
    );
  const held = new Set(rows.flatMap((row) => row.modelIds));
  if (modelIds.some((id) => held.has(id))) {
    throw new BadRequestException(MODEL_ALREADY_HELD_MESSAGE);
  }
}

export async function assertHeldModelsRemainAllowed(
  db: Database | Transaction,
  apiKeyId: string,
  allowedModelIds: string[],
): Promise<void> {
  const rows = await db
    .select({ modelIds: apiKeyAllowances.modelIds })
    .from(apiKeyAllowances)
    .where(eq(apiKeyAllowances.apiKeyId, apiKeyId));
  const removed = rows
    .flatMap((row) => row.modelIds)
    .some((modelId) => !allowedModelIds.includes(modelId));
  if (removed) {
    throw new BadRequestException(HELD_MODEL_REMOVED_MESSAGE);
  }
}
