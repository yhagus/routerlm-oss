import { Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { CatalogGapPage } from './models/catalog-gap';
import { ListCatalogGapsQuery } from './queries/impl/list-catalog-gaps.query';
import {
  type CatalogGapPageQuery,
  catalogGapPageQuerySchema,
} from './schemas/catalog-gap-page-query.schema';

@DashboardController('catalog')
export class CatalogGapsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('gaps')
  listCatalogGaps(
    @Query({ schema: catalogGapPageQuerySchema }) query: CatalogGapPageQuery,
  ): Promise<CatalogGapPage> {
    return this.queryBus.execute(new ListCatalogGapsQuery(query));
  }
}
