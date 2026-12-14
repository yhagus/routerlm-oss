import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { inArray } from 'drizzle-orm';
import { loadOptionalProviders } from '@/catalog/models/load-catalog';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import {
  type CatalogChoice,
  ListCatalogProvidersQuery,
} from '@/upstream/queries/impl/list-catalog-providers.query';

@QueryHandler(ListCatalogProvidersQuery)
export class ListCatalogProvidersHandler implements IQueryHandler<ListCatalogProvidersQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute(): Promise<CatalogChoice[]> {
    const catalog = await loadOptionalProviders();
    const existing = await this.db
      .select({
        slug: providers.slug,
        userId: providers.userId,
        isFromCatalog: providers.isFromCatalog,
      })
      .from(providers)
      .where(
        inArray(
          providers.slug,
          catalog.map((entry) => entry.slug),
        ),
      );
    return catalog.map(({ slug, name, termsRisk }) => {
      const holder = existing.find((row) => row.slug === slug);
      let status: CatalogChoice['status'] = 'available';
      if (holder) {
        status = holder.userId === null && holder.isFromCatalog ? 'added' : 'slug-taken';
      }
      return { slug, name, termsRisk: termsRisk ?? false, status };
    });
  }
}
