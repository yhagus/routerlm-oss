import { NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts } from '@/db/schemas';
import { providerAccountOwnedBy } from '@/upstream/models/workspace-scope';
import { RequireOwnedProviderAccountQuery } from '@/upstream/queries/impl/require-owned-provider-account.query';

@QueryHandler(RequireOwnedProviderAccountQuery)
export class RequireOwnedProviderAccountHandler implements IQueryHandler<RequireOwnedProviderAccountQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ providerAccountId, userId }: RequireOwnedProviderAccountQuery): Promise<void> {
    const [account] = await this.db
      .select({ id: providerAccounts.id })
      .from(providerAccounts)
      .where(providerAccountOwnedBy(providerAccountId, userId));
    if (!account) {
      throw new NotFoundException('Provider Account not found');
    }
  }
}
