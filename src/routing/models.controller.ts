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
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
import { CreateModelCommand } from './commands/impl/create-model.command';
import { DeleteModelCommand } from './commands/impl/delete-model.command';
import { UpdateModelCommand } from './commands/impl/update-model.command';
import type { Model, ModelDetail, ModelSummary } from './models/model';
import { GetModelQuery } from './queries/impl/get-model.query';
import { ListModelsQuery } from './queries/impl/list-models.query';
import {
  type ModelChanges,
  modelChangesSchema,
  type NewModel,
  newModelSchema,
} from './schemas/routing.schema';

@DashboardController('models')
export class ModelsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listModels(@CurrentUser() user: User): Promise<ModelSummary[]> {
    return this.queryBus.execute(new ListModelsQuery(user.id));
  }

  @Get(':id')
  getModel(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) modelId: string,
  ): Promise<ModelDetail> {
    return this.queryBus.execute(new GetModelQuery(modelId, user.id));
  }

  @Post()
  createModel(
    @CurrentUser() user: User,
    @Body({ schema: newModelSchema }) newModel: NewModel,
  ): Promise<Model> {
    return this.commandBus.execute(new CreateModelCommand(newModel, user.id));
  }

  @Patch(':id')
  updateModel(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Body({ schema: modelChangesSchema }) changes: ModelChanges,
  ): Promise<Model> {
    return this.commandBus.execute(new UpdateModelCommand(modelId, user.id, changes));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteModel(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) modelId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteModelCommand(modelId, user.id));
  }
}
