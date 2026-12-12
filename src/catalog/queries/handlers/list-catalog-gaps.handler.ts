import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { providers, upstreamModels } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import type { CatalogGapPage, NewestUpstreamModel } from '@/catalog/models/catalog-gap';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import { ModelsDevReader } from '@/catalog/providers/models-dev-reader';
import { ListCatalogGapsQuery } from '@/catalog/queries/impl/list-catalog-gaps.query';

@QueryHandler(ListCatalogGapsQuery)
export class ListCatalogGapsHandler implements IQueryHandler<ListCatalogGapsQuery> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly modelsDev: ModelsDevReader,
  ) {}

  async execute({ pageQuery }: ListCatalogGapsQuery): Promise<CatalogGapPage> {
    const snapshot = await this.modelsDev.readModels();
    if (snapshot === null) {
      return {
        checkedAt: null,
        items: [],
        total: 0,
        page: pageQuery.page,
        pageSize: pageQuery.pageSize,
      };
    }

    const shippedProviders = (await loadCatalog(CATALOG_DIRECTORY)).filter(
      (provider) => provider.modelsDevProviderId !== undefined,
    );
    const stored = await this.db
      .select({
        slug: providers.slug,
        name: providers.name,
        upstreamModelId: upstreamModels.upstreamModelId,
      })
      .from(providers)
      .leftJoin(
        upstreamModels,
        and(eq(upstreamModels.providerId, providers.id), isNull(upstreamModels.userId)),
      )
      .where(
        and(
          isNull(providers.userId),
          inArray(
            providers.slug,
            shippedProviders.map((provider) => provider.slug),
          ),
        ),
      );

    const listed: NewestUpstreamModel[] = [];
    for (const shipped of shippedProviders) {
      const rows = stored.filter((row) => row.slug === shipped.slug);
      const providerName = rows[0]?.name;
      if (providerName === undefined || shipped.modelsDevProviderId === undefined) continue;
      const heldModelIds = new Set(rows.map((row) => row.upstreamModelId));
      const models = snapshot.modelsByProviderId.get(shipped.modelsDevProviderId) ?? [];
      for (const model of models) {
        listed.push({
          held: heldModelIds.has(model.id),
          providerSlug: shipped.slug,
          providerName,
          upstreamModelId: model.id,
          name: model.name,
          releaseDate: model.releaseDate,
        });
      }
    }

    listed.sort(compareByRelease);
    const matching = listed
      .filter((model) => pageQuery.held === undefined || model.held === pageQuery.held)
      .filter((model) => matchesSearch(model, pageQuery.q));
    const start = (pageQuery.page - 1) * pageQuery.pageSize;
    return {
      checkedAt: snapshot.checkedAt,
      items: matching.slice(start, start + pageQuery.pageSize),
      total: matching.length,
      page: pageQuery.page,
      pageSize: pageQuery.pageSize,
    };
  }
}

function compareByRelease(a: NewestUpstreamModel, b: NewestUpstreamModel): number {
  if (a.releaseDate === null && b.releaseDate === null) {
    return byModelIdentity(a, b);
  }
  if (a.releaseDate === null) return 1;
  if (b.releaseDate === null) return -1;
  return b.releaseDate.localeCompare(a.releaseDate) || byModelIdentity(a, b);
}

function byModelIdentity(a: NewestUpstreamModel, b: NewestUpstreamModel): number {
  return (
    a.upstreamModelId.localeCompare(b.upstreamModelId) ||
    a.providerSlug.localeCompare(b.providerSlug)
  );
}

function matchesSearch(model: NewestUpstreamModel, search: string | undefined): boolean {
  if (search === undefined) return true;
  const needle = search.toLowerCase();
  return [model.providerName, model.name, model.upstreamModelId].some((field) =>
    field.toLowerCase().includes(needle),
  );
}
