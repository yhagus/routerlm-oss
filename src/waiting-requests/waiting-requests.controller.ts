import { Headers } from '@nestjs/common';
import type { Workspace } from '@/auth/models/workspace';
import { selectedWorkspaces, USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
import { Get } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CurrentWorkspace, WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import type { WaitingRequestCount, WaitingRequestList } from './models/waiting-requests';
import { CountWaitingRequestsQuery } from './queries/impl/count-waiting-requests.query';
import { ListWaitingRequestsQuery } from './queries/impl/list-waiting-requests.query';

@DashboardController('waiting-requests')
export class WaitingRequestsController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  listWaitingRequests(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
  ): Promise<WaitingRequestList> {
    return this.queryBus.execute(
      new ListWaitingRequestsQuery(selectedWorkspaces(workspace, filterUsers)),
    );
  }

  @Get('count')
  countWaitingRequests(@WorkspaceOwnerId() ownerId: string): Promise<WaitingRequestCount> {
    return this.queryBus.execute(new CountWaitingRequestsQuery(ownerId));
  }
}
