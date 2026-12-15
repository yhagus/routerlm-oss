import { selectedOwner } from '@/libs/models/workspace-selection';
import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Logger } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import {
  apiKeys,
  integrations,
  providerAccounts,
  providers,
  upstreamModels,
  users,
} from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import type { StoredAffinity } from '@/inference/schemas/affinity.schema';
import type { AffinityList } from '@/affinities/models/affinities';
import { type AffinityDirectory, affinityRowsOf } from '@/affinities/models/affinity-rows';
import { StoredAffinities } from '@/affinities/providers/stored-affinities';
import { ListAffinitiesQuery } from '@/affinities/queries/impl/list-affinities.query';

const UNAVAILABLE: AffinityList = { available: false, affinities: [] };

@QueryHandler(ListAffinitiesQuery)
export class ListAffinitiesHandler implements IQueryHandler<ListAffinitiesQuery> {
  private readonly logger = new Logger(ListAffinitiesHandler.name);

  constructor(
    private readonly storedAffinities: StoredAffinities,
    @InjectDrizzle() private readonly db: Database,
  ) {}

  async execute({ scope, filter }: ListAffinitiesQuery): Promise<AffinityList> {
    const stored = await this.readStoredAffinities();
    if (!stored) {
      return UNAVAILABLE;
    }
    const directory = await this.directoryOf(scope, stored);
    return { available: true, affinities: affinityRowsOf(stored, directory, filter) };
  }

  private async readStoredAffinities(): Promise<StoredAffinity[] | null> {
    try {
      return await this.storedAffinities.all();
    } catch (error) {
      this.logger.warn(`Affinities not read: ${String(error)}`);
      return null;
    }
  }

  private async directoryOf(
    scope: WorkspaceSelection,
    stored: StoredAffinity[],
  ): Promise<AffinityDirectory> {
    const apiKeyIds = new Set<string>();
    const userIds = new Set<string>();
    const integrationIds = new Set<string>();
    const upstreamModelIds = new Set<string>();
    const providerAccountIds = new Set<string>();
    for (const { owner, upstreamModelId, providerAccountId } of stored) {
      if (owner.kind === 'api-key') {
        apiKeyIds.add(owner.apiKeyId);
        if (owner.customer) {
          integrationIds.add(owner.customer.integrationId);
        }
      } else {
        userIds.add(owner.userId);
      }
      upstreamModelIds.add(upstreamModelId);
      providerAccountIds.add(providerAccountId);
    }
    const [apiKeyRows, userRows, integrationRows, upstreamModelRows, accountRows] =
      await Promise.all([
        this.db
          .select({ id: apiKeys.id, name: apiKeys.name })
          .from(apiKeys)
          .where(and(selectedOwner(apiKeys.userId, scope), inArray(apiKeys.id, [...apiKeyIds]))),
        this.db
          .select({ id: users.id, email: users.email })
          .from(users)
          .where(and(selectedOwner(users.id, scope), inArray(users.id, [...userIds]))),
        this.db
          .select({ id: integrations.id, name: integrations.name })
          .from(integrations)
          .where(inArray(integrations.id, [...integrationIds])),
        this.db
          .select({
            id: upstreamModels.id,
            upstreamModelId: upstreamModels.upstreamModelId,
            name: upstreamModels.name,
          })
          .from(upstreamModels)
          .where(inArray(upstreamModels.id, [...upstreamModelIds])),
        this.db
          .select({
            id: providerAccounts.id,
            userId: providerAccounts.userId,
            name: providerAccounts.name,
            providerId: providers.id,
            providerName: providers.name,
            providerSlug: providers.slug,
          })
          .from(providerAccounts)
          .innerJoin(providers, eq(providers.id, providerAccounts.providerId))
          .where(
            and(
              selectedOwner(providerAccounts.userId, scope),
              inArray(providerAccounts.id, [...providerAccountIds]),
            ),
          ),
      ]);
    return {
      apiKeyNames: new Map(apiKeyRows.map(({ id, name }) => [id, name])),
      userEmails: new Map(userRows.map(({ id, email }) => [id, email])),
      integrationNames: new Map(integrationRows.map(({ id, name }) => [id, name])),
      upstreamModelNames: new Map(
        upstreamModelRows.map(({ id, upstreamModelId, name }) => [id, name ?? upstreamModelId]),
      ),
      providerAccounts: new Map(
        accountRows.map(({ id, userId, name, providerId, providerName, providerSlug }) => [
          id,
          { name, userId, provider: { id: providerId, name: providerName, slug: providerSlug } },
        ]),
      ),
    };
  }
}
