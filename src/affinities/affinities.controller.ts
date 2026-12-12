import { Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { WorkspaceOwnerId } from '@/auth/decorators/workspace-owner-id.decorator';
import type { AffinityList } from './models/affinities';
import { ListAffinitiesQuery } from './queries/impl/list-affinities.query';
import {
  type AffinityListQuery,
  affinityListQuerySchema,
} from './schemas/affinity-list-query.schema';

@DashboardController('affinities')
export class AffinitiesController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  listAffinities(
    @WorkspaceOwnerId() ownerId: string,
    @Query({ schema: affinityListQuerySchema }) filter: AffinityListQuery,
  ): Promise<AffinityList> {
    return this.queryBus.execute(new ListAffinitiesQuery(ownerId, filter));
  }
}
