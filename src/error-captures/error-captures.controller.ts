import { Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { WorkspaceOwnerId } from '@/auth/decorators/workspace-owner-id.decorator';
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
    @WorkspaceOwnerId() ownerId: string,
    @Query({ schema: errorCapturePageQuerySchema })
    query: ErrorCapturePageQuery,
  ): Promise<ErrorCapturePage> {
    return this.queryBus.execute(new ListErrorCapturesQuery(ownerId, query));
  }

  @Get(':id')
  showErrorCapture(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ErrorCaptureDetail> {
    return this.queryBus.execute(new ShowErrorCaptureQuery(ownerId, id));
  }
}
