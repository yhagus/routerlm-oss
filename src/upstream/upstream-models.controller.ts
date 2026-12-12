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
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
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
    @CurrentUser() user: User,
    @Query({ schema: upstreamModelListQuerySchema }) filter: UpstreamModelListQuery,
  ): Promise<ListedUpstreamModel[]> {
    return this.queryBus.execute(new ListUpstreamModelsQuery(user.id, filter));
  }

  @Post()
  createUpstreamModel(
    @CurrentUser() user: User,
    @Body({ schema: newUpstreamModelSchema }) newUpstreamModel: NewUpstreamModel,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(new CreateUpstreamModelCommand(newUpstreamModel, user));
  }

  @Patch(':id')
  updateUpstreamModel(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
    @Body({ schema: upstreamModelChangesSchema }) changes: UpstreamModelChanges,
  ): Promise<UpstreamModel> {
    return this.commandBus.execute(new UpdateUpstreamModelCommand(upstreamModelId, user, changes));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUpstreamModel(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteUpstreamModelCommand(upstreamModelId, user));
  }
}
