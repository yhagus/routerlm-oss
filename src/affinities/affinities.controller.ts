import type { Workspace } from '@/auth/models/workspace';
import { selectedWorkspaces, USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
import { Headers, Get, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CurrentWorkspace } from '@/auth/decorators/current-workspace.decorator';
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
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Query({ schema: affinityListQuerySchema }) filter: AffinityListQuery,
  ): Promise<AffinityList> {
    return this.queryBus.execute(
      new ListAffinitiesQuery(selectedWorkspaces(workspace, filterUsers), filter),
    );
  }
}
