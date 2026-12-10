import { BadRequestException, ConflictException } from '@nestjs/common';
import { and, count, eq, isNull, ne } from 'drizzle-orm';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import { allowsEveryModel, type AllowedModels } from '@/libs/models/allowed-models';
import { MAX_MODEL_ALLOWANCES } from '@/api-keys/schemas/api-key.schema';
import { assertUserOwnsKey } from './find-unrevoked-api-key';

export const MODEL_ALLOWANCE_REVOKED_MESSAGE = "A revoked API Key can't be changed.";
export const MODEL_ALLOWANCE_NOT_FOUND_MESSAGE = 'Model Allowance not found';
export const MODEL_NOT_ALLOWED_MESSAGE =
  "A Model Allowance can only hold Models listed in the API Key's Allowed Models.";
export const MODEL_GROUP_NOT_ALLOWED_MESSAGE =
  "A Model Allowance can only hold Model Groups listed in the API Key's Allowed Model Groups.";
export const MODEL_ALREADY_HELD_MESSAGE =
  'That Model is already in another Model Allowance of this API Key.';
export const MODEL_GROUP_ALREADY_HELD_MESSAGE =
  'That Model Group is already in another Model Allowance of this API Key.';
export const HELD_MODEL_REMOVED_MESSAGE =
  "A Model held by a Model Allowance can't be removed from the API Key's Allowed Models.";
export const HELD_MODEL_GROUP_REMOVED_MESSAGE =
  "A Model Group held by a Model Allowance can't be removed from the API Key's Allowed Model Groups.";
export const NO_ALLOWANCE_TARGETS_MESSAGE =
  'A Model Allowance needs at least one Model or Model Group.';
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

export interface AllowanceTargets {
  modelIds: string[];
  modelGroupIds: string[];
}

export function combinedTargetsOf(allowances: AllowanceTargets[]): AllowanceTargets {
  return {
    modelIds: [...new Set(allowances.flatMap((allowance) => allowance.modelIds))],
    modelGroupIds: [...new Set(allowances.flatMap((allowance) => allowance.modelGroupIds))],
  };
}

export function assertHasTargets(targets: AllowanceTargets): void {
  if (targets.modelIds.length === 0 && targets.modelGroupIds.length === 0) {
    throw new BadRequestException(NO_ALLOWANCE_TARGETS_MESSAGE);
  }
}

export function assertTargetsAllowedToKey(
  allowed: AllowedModels,
  targets: Partial<AllowanceTargets>,
): void {
  const modelIds = targets.modelIds ?? [];
  if (modelIds.some((id) => !allowed.allowedModelIds.includes(id))) {
    throw new BadRequestException(MODEL_NOT_ALLOWED_MESSAGE);
  }
  const modelGroupIds = targets.modelGroupIds ?? [];
  if (modelGroupIds.some((id) => !allowed.allowedModelGroupIds.includes(id))) {
    throw new BadRequestException(MODEL_GROUP_NOT_ALLOWED_MESSAGE);
  }
}

export async function appendToAllowedModels(
  tx: Transaction,
  key: KeyAllowedModels,
  targets: Partial<AllowanceTargets>,
): Promise<AllowedModels> {
  if (allowsEveryModel(key)) {
    throw new ConflictException(EVERY_MODEL_ALLOWED_MESSAGE);
  }
  const allowed: AllowedModels = {
    allowedModelIds: withMissingAppended(key.allowedModelIds, targets.modelIds ?? []),
    allowedModelGroupIds: withMissingAppended(
      key.allowedModelGroupIds,
      targets.modelGroupIds ?? [],
    ),
  };
  await tx.update(apiKeys).set(allowed).where(eq(apiKeys.id, key.id));
  return allowed;
}

function withMissingAppended(listed: string[], wanted: string[]): string[] {
  return [...listed, ...wanted.filter((id) => !listed.includes(id))];
}

export function assertNoOverlapInList(allowances: AllowanceTargets[]): void {
  assertNoneRepeated(
    allowances.map((allowance) => allowance.modelIds),
    MODEL_ALREADY_HELD_MESSAGE,
  );
  assertNoneRepeated(
    allowances.map((allowance) => allowance.modelGroupIds),
    MODEL_GROUP_ALREADY_HELD_MESSAGE,
  );
}

function assertNoneRepeated(lists: string[][], message: string): void {
  const seen = new Set<string>();
  for (const id of lists.flat()) {
    if (seen.has(id)) {
      throw new BadRequestException(message);
    }
    seen.add(id);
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
  targets: Partial<AllowanceTargets>,
  exceptAllowanceId?: string,
): Promise<void> {
  const others = await db
    .select({
      modelIds: apiKeyAllowances.modelIds,
      modelGroupIds: apiKeyAllowances.modelGroupIds,
    })
    .from(apiKeyAllowances)
    .where(
      and(
        eq(apiKeyAllowances.apiKeyId, apiKeyId),
        exceptAllowanceId === undefined ? undefined : ne(apiKeyAllowances.id, exceptAllowanceId),
      ),
    );
  const heldModelIds = new Set(others.flatMap((other) => other.modelIds));
  if ((targets.modelIds ?? []).some((id) => heldModelIds.has(id))) {
    throw new BadRequestException(MODEL_ALREADY_HELD_MESSAGE);
  }
  const heldModelGroupIds = new Set(others.flatMap((other) => other.modelGroupIds));
  if ((targets.modelGroupIds ?? []).some((id) => heldModelGroupIds.has(id))) {
    throw new BadRequestException(MODEL_GROUP_ALREADY_HELD_MESSAGE);
  }
}

export async function assertHeldModelsRemainAllowed(
  db: Database | Transaction,
  apiKeyId: string,
  allowed: Partial<AllowedModels>,
): Promise<void> {
  const held = await db
    .select({
      modelIds: apiKeyAllowances.modelIds,
      modelGroupIds: apiKeyAllowances.modelGroupIds,
    })
    .from(apiKeyAllowances)
    .where(eq(apiKeyAllowances.apiKeyId, apiKeyId));
  const { allowedModelIds, allowedModelGroupIds } = allowed;
  if (
    allowedModelIds &&
    held.flatMap((allowance) => allowance.modelIds).some((id) => !allowedModelIds.includes(id))
  ) {
    throw new BadRequestException(HELD_MODEL_REMOVED_MESSAGE);
  }
  if (
    allowedModelGroupIds &&
    held
      .flatMap((allowance) => allowance.modelGroupIds)
      .some((id) => !allowedModelGroupIds.includes(id))
  ) {
    throw new BadRequestException(HELD_MODEL_GROUP_REMOVED_MESSAGE);
  }
}

export function allowedModelsWithout(
  allowed: AllowedModels,
  deleted: AllowanceTargets,
): AllowedModels {
  return {
    allowedModelIds: allowed.allowedModelIds.filter((id) => !deleted.modelIds.includes(id)),
    allowedModelGroupIds: allowed.allowedModelGroupIds.filter(
      (id) => !deleted.modelGroupIds.includes(id),
    ),
  };
}
