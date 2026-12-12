import {
  Body,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentWorkspace, WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import type { Workspace } from '@/auth/models/workspace';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CreateUpstreamModelCommand } from './commands/impl/create-upstream-model.command';
import { DeleteUpstreamModelCommand } from './commands/impl/delete-upstream-model.command';
import { UpdateUpstreamModelCommand } from './commands/impl/update-upstream-model.command';
import type { ListedUpstreamModel, UpstreamModel } from './models/upstream-model';
import { ListUpstreamModelsQuery } from './queries/impl/list-upstream-models.query';
import {
  type NewUpstreamModel,
  newUpstreamModelSchema,
  type UpstreamModelChanges,
  upstreamModelChangesSchema,
} from './schemas/upstream.schema';
import {
  type UpstreamModelListQuery,
  upstreamModelListQuerySchema,
} from './schemas/upstream-model-list-query.schema';

@DashboardController('upstream-models')
export class UpstreamModelsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listUpstreamModels(
    @WorkspaceOwnerId() ownerId: string,
    @Query({ schema: upstreamModelListQuerySchema }) filter: UpstreamModelListQuery,
  ): Promise<ListedUpstreamModel[]> {
    return this.queryBus.execute(new ListUpstreamModelsQuery(ownerId, filter));
  }

  @Post()
  createUpstreamModel(
    @CurrentWorkspace() workspace: Workspace,
    @Body({ schema: newUpstreamModelSchema }) newUpstreamModel: NewUpstreamModel,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(new CreateUpstreamModelCommand(newUpstreamModel, workspace));
  }

  @Patch(':id')
  updateUpstreamModel(
    @CurrentWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
    @Body({ schema: upstreamModelChangesSchema }) changes: UpstreamModelChanges,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(
      new UpdateUpstreamModelCommand(upstreamModelId, workspace, changes),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUpstreamModel(
    @CurrentWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteUpstreamModelCommand(upstreamModelId, workspace));
  }
}
