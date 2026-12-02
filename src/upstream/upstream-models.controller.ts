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
    @Query({ schema: upstreamModelListQuerySchema }) filter: UpstreamModelListQuery,
  ): Promise<ListedUpstreamModel[]> {
    return this.queryBus.execute(new ListUpstreamModelsQuery(filter));
  }

  @Post()
  createUpstreamModel(
    @Body({ schema: newUpstreamModelSchema }) newUpstreamModel: NewUpstreamModel,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(new CreateUpstreamModelCommand(newUpstreamModel));
  }

  @Patch(':id')
  updateUpstreamModel(
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
    @Body({ schema: upstreamModelChangesSchema }) changes: UpstreamModelChanges,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(new UpdateUpstreamModelCommand(upstreamModelId, changes));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUpstreamModel(@Param('id', ParseUUIDPipe) upstreamModelId: string): Promise<void> {
    return this.commandBus.execute(new DeleteUpstreamModelCommand(upstreamModelId));
  }
}
