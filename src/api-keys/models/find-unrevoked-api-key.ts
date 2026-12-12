import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import { ownedBy } from '@/libs/models/workspace-ownership';

export async function findUnrevokedApiKey(
  db: Database,
  id: string,
  userId: string,
  revokedMessage: string,
): Promise<{ encryptedKey: string | null; integrationId: string | null }> {
  const [found] = await db
    .select({
      encryptedKey: apiKeys.encryptedKey,
      integrationId: apiKeys.integrationId,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(ownedBy(apiKeys, id, userId));
  if (!found) {
    throw new NotFoundException('API Key not found');
  }
  if (found.revokedAt !== null) {
    throw new ConflictException(revokedMessage);
  }
  return { encryptedKey: found.encryptedKey, integrationId: found.integrationId };
}

export function assertUserOwnsKey(found: { integrationId: string | null }): void {
  if (found.integrationId !== null) {
    throw new ConflictException(
      "An Integration's API Key is managed by its Integration; it can only be revoked here.",
    );
  }
}
