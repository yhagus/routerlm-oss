import { NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import type { Database, Transaction } from '@/db/schemas/relations';
import { modelGroupMembers, modelGroups } from '@/db/schemas';
import type { ModelGroupRef } from './model';

export async function replaceModelGroups(
  transaction: Transaction,
  model: { id: string; userId: string },
  groupIds: string[],
): Promise<void> {
  const ownedGroups = await transaction
    .select({ id: modelGroups.id })
    .from(modelGroups)
    .where(and(inArray(modelGroups.id, groupIds), eq(modelGroups.userId, model.userId)));
  if (ownedGroups.length !== groupIds.length) {
    throw new NotFoundException('Model Group not found');
  }
  await transaction.delete(modelGroupMembers).where(eq(modelGroupMembers.modelId, model.id));
  await transaction
    .insert(modelGroupMembers)
    .values(groupIds.map((modelGroupId) => ({ modelId: model.id, modelGroupId })));
}

export async function findModelGroups(db: Database, modelId: string): Promise<ModelGroupRef[]> {
  const groupsByModelId = await findGroupsByModelId(db, eq(modelGroupMembers.modelId, modelId));
  return groupsByModelId.get(modelId) ?? [];
}

export async function findGroupsByModelId(
  db: Database,
  membershipFilter?: SQL,
): Promise<Map<string, ModelGroupRef[]>> {
  const rows = await db
    .select({
      modelId: modelGroupMembers.modelId,
      id: modelGroups.id,
      name: modelGroups.name,
      slug: modelGroups.slug,
    })
    .from(modelGroupMembers)
    .innerJoin(modelGroups, eq(modelGroupMembers.modelGroupId, modelGroups.id))
    .where(membershipFilter)
    .orderBy(asc(modelGroups.name));
  const groupsByModelId = new Map<string, ModelGroupRef[]>();
  for (const { modelId, ...group } of rows) {
    groupsByModelId.set(modelId, [...(groupsByModelId.get(modelId) ?? []), group]);
  }
  return groupsByModelId;
}
