import { NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { desc, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeyRotations, apiKeys, users } from '@/db/schemas';
import type { ApiKeyRotation } from '@/api-keys/models/api-key';
import { apiKeyOwnedBy } from '@/api-keys/models/find-unrevoked-api-key';
import { ListApiKeyRotationsQuery } from '@/api-keys/queries/impl/list-api-key-rotations.query';

@QueryHandler(ListApiKeyRotationsQuery)
export class ListApiKeyRotationsHandler implements IQueryHandler<ListApiKeyRotationsQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ apiKeyId, userId }: ListApiKeyRotationsQuery): Promise<ApiKeyRotation[]> {
    const [apiKey] = await this.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(apiKeyOwnedBy(apiKeyId, userId));
    if (!apiKey) {
      throw new NotFoundException('API Key not found');
    }
    const rows = await this.db
      .select({
        id: apiKeyRotations.id,
        rotatedAt: apiKeyRotations.rotatedAt,
        rotatorId: users.id,
        rotatorEmail: users.email,
        previousKeyId: apiKeyRotations.previousKeyId,
        newKeyId: apiKeyRotations.newKeyId,
      })
      .from(apiKeyRotations)
      .leftJoin(users, eq(apiKeyRotations.rotatedById, users.id))
      .where(eq(apiKeyRotations.apiKeyId, apiKeyId))
      .orderBy(desc(apiKeyRotations.rotatedAt));
    return rows.map(({ rotatorId, rotatorEmail, ...row }) => ({
      ...row,
      rotatedBy: rotatorId && rotatorEmail ? { id: rotatorId, email: rotatorEmail } : null,
    }));
  }
}
