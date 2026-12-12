import { NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import { RequireOwnedApiKeyQuery } from '@/api-keys/queries/impl/require-owned-api-key.query';
import { ownedBy } from '@/libs/models/workspace-ownership';

@QueryHandler(RequireOwnedApiKeyQuery)
export class RequireOwnedApiKeyHandler implements IQueryHandler<RequireOwnedApiKeyQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ apiKeyId, userId }: RequireOwnedApiKeyQuery): Promise<void> {
    const [apiKey] = await this.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(ownedBy(apiKeys, apiKeyId, userId));
    if (!apiKey) {
      throw new NotFoundException('API Key not found');
    }
  }
}
