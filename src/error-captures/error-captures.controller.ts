import type { Workspace } from '@/auth/models/workspace';
import { selectedWorkspaces, USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
import { Headers, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CurrentWorkspace } from '@/auth/decorators/current-workspace.decorator';
import type { ErrorCaptureDetail, ErrorCapturePage } from './models/error-capture';
import { ListErrorCapturesQuery } from './queries/impl/list-error-captures.query';
import { ShowErrorCaptureQuery } from './queries/impl/show-error-capture.query';
import {
  type ErrorCapturePageQuery,
  errorCapturePageQuerySchema,
} from './schemas/error-capture-page-query.schema';

@DashboardController('error-captures')
export class ErrorCapturesController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  listErrorCaptures(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Query({ schema: errorCapturePageQuerySchema })
    query: ErrorCapturePageQuery,
  ): Promise<ErrorCapturePage> {
    return this.queryBus.execute(
      new ListErrorCapturesQuery(selectedWorkspaces(workspace, filterUsers), query),
    );
  }

  @Get(':id')
  showErrorCapture(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ErrorCaptureDetail> {
    return this.queryBus.execute(
      new ShowErrorCaptureQuery(selectedWorkspaces(workspace, filterUsers), id),
    );
  }
}
