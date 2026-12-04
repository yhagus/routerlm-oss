import { Query } from '@nestjs/cqrs';
import type { CatalogGapPage } from '@/catalog/models/catalog-gap';
import type { CatalogGapPageQuery } from '@/catalog/schemas/catalog-gap-page-query.schema';

export class ListCatalogGapsQuery extends Query<CatalogGapPage> {
  constructor(readonly pageQuery: CatalogGapPageQuery) {
    super();
  }
}
