import { ListFilterChoicesQuery } from './queries/impl/list-filter-choices.query';
import type { Workspace } from '@/auth/models/workspace';
import { selectedWorkspaces, USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
import { Headers, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CurrentWorkspace } from '@/auth/decorators/current-workspace.decorator';
import type { UsageLogDetail, UsageLogPage, UsageSummary } from './models/usage';
import { ListUsageLogsQuery } from './queries/impl/list-usage-logs.query';
import { ShowUsageLogQuery } from './queries/impl/show-usage-log.query';
import { SummarizeUsageQuery } from './queries/impl/summarize-usage.query';
import {
  type UsageFilter,
  usageFilterSchema,
  type UsagePageQuery,
  usagePageQuerySchema,
} from './schemas/usage.schema';

@DashboardController('usage')
export class UsageController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  listUsageLogs(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Query({ schema: usagePageQuerySchema }) query: UsagePageQuery,
  ): Promise<UsageLogPage> {
    return this.queryBus.execute(
      new ListUsageLogsQuery(selectedWorkspaces(workspace, filterUsers), query),
    );
  }

  @Get('totals')
  summarizeUsage(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Query({ schema: usageFilterSchema }) filter: UsageFilter,
  ): Promise<UsageSummary> {
    return this.queryBus.execute(
      new SummarizeUsageQuery(selectedWorkspaces(workspace, filterUsers), filter),
    );
  }

  @Get('filter-choices')
  listFilterChoices(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
  ) {
    return this.queryBus.execute(
      new ListFilterChoicesQuery(selectedWorkspaces(workspace, filterUsers)),
    );
  }

  @Get(':id')
  showUsageLog(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<UsageLogDetail> {
    return this.queryBus.execute(
      new ShowUsageLogQuery(selectedWorkspaces(workspace, filterUsers), id),
    );
  }
}
