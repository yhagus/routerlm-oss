import { type IQueryHandler, QueryBus, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, ilike, or, type SQL, sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { upstreamModels } from '@/db/schemas';
import { ListAttachedPricingWindowsQuery } from '@/pricing-windows/queries/impl/list-attached-pricing-windows.query';
import type { ListedUpstreamModel } from '@/upstream/models/upstream-model';
import { upstreamModelVisibleTo } from '@/upstream/models/workspace-scope';
import { ListUpstreamModelsQuery } from '@/upstream/queries/impl/list-upstream-models.query';
import type { UpstreamModelListQuery } from '@/upstream/schemas/upstream-model-list-query.schema';
import { containing } from '@/usage/models/usage-filters';

@QueryHandler(ListUpstreamModelsQuery)
export class ListUpstreamModelsHandler implements IQueryHandler<ListUpstreamModelsQuery> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly queryBus: QueryBus,
  ) {}

  async execute({ userId, filter }: ListUpstreamModelsQuery): Promise<ListedUpstreamModel[]> {
    const listQuery = this.db
      .select()
      .from(upstreamModels)
      .where(and(upstreamModelVisibleTo(userId), whereFilter(filter)))
      .orderBy(
        asc(upstreamModels.providerId),
        asc(upstreamModels.upstreamModelId),
        asc(sql`${upstreamModels.userId} is not null`),
      );
    const [rows, pricingWindowsByUpstreamModelId] = await Promise.all([
      filter.limit === undefined ? listQuery : listQuery.limit(filter.limit),
      this.queryBus.execute(new ListAttachedPricingWindowsQuery()),
    ]);
    return rows.map((row) => ({
      ...row,
      pricingWindows: pricingWindowsByUpstreamModelId.get(row.id) ?? [],
    }));
  }
}

function whereFilter(filter: UpstreamModelListQuery): SQL | undefined {
  return and(
    filter.providerId === undefined ? undefined : eq(upstreamModels.providerId, filter.providerId),
    filter.kind === undefined ? undefined : eq(upstreamModels.kind, filter.kind),
    filter.q === undefined ? undefined : containsQuery(filter.q),
  );
}

function containsQuery(text: string): SQL | undefined {
  const pattern = containing(text);
  return or(ilike(upstreamModels.upstreamModelId, pattern), ilike(upstreamModels.name, pattern));
}
