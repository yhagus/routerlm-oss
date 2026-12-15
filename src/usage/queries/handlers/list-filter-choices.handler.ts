import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq, isNull, or } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import {
  apiKeys,
  apiKeyAllowances,
  integrations,
  models,
  providers,
  providerAccounts,
} from '@/db/schemas';
import { selectedOwner } from '@/libs/models/workspace-selection';
import { ListFilterChoicesQuery } from '@/usage/queries/impl/list-filter-choices.query';

@QueryHandler(ListFilterChoicesQuery)
export class ListFilterChoicesHandler implements IQueryHandler<ListFilterChoicesQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ scope }: ListFilterChoicesQuery) {
    const [modelRows, keys, allowances, integrationRows, accounts, providerRows] =
      await Promise.all([
        this.db
          .select({
            id: models.id,
            userId: models.userId,
            name: models.name,
            displayName: models.displayName,
          })
          .from(models)
          .where(selectedOwner(models.userId, scope))
          .orderBy(asc(models.name)),
        this.db
          .select({ id: apiKeys.id, userId: apiKeys.userId, name: apiKeys.name })
          .from(apiKeys)
          .where(selectedOwner(apiKeys.userId, scope))
          .orderBy(asc(apiKeys.name)),
        this.db
          .select({ id: apiKeyAllowances.id, label: apiKeyAllowances.label, apiKeyId: apiKeys.id })
          .from(apiKeyAllowances)
          .innerJoin(apiKeys, eq(apiKeys.id, apiKeyAllowances.apiKeyId))
          .where(selectedOwner(apiKeys.userId, scope)),
        this.db
          .select({ id: integrations.id, userId: integrations.userId, name: integrations.name })
          .from(integrations)
          .where(selectedOwner(integrations.userId, scope))
          .orderBy(asc(integrations.name)),
        this.db
          .select({
            id: providerAccounts.id,
            userId: providerAccounts.userId,
            name: providerAccounts.name,
            providerId: providerAccounts.providerId,
          })
          .from(providerAccounts)
          .where(selectedOwner(providerAccounts.userId, scope))
          .orderBy(asc(providerAccounts.name)),
        this.db
          .select({
            id: providers.id,
            userId: providers.userId,
            name: providers.name,
            logo: providers.logo,
            endpoints: providers.endpoints,
          })
          .from(providers)
          .where(or(isNull(providers.userId), selectedOwner(providers.userId, scope)))
          .orderBy(asc(providers.name)),
      ]);
    return {
      models: modelRows,
      keys,
      allowances,
      integrations: integrationRows,
      accounts,
      providers: providerRows,
    };
  }
}
