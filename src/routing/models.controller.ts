import type { Workspace } from '@/auth/models/workspace';
import { selectedWorkspaces, USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
import { DeletePersonaCommand } from './commands/impl/delete-persona.command';
import { SavePersonaCommand } from './commands/impl/save-persona.command';
import {
  type PersonaDraft,
  personaDraftSchema,
  type PersonaPatch,
  personaPatchSchema,
  type PersonaPreviewInput,
  personaPreviewSchema,
} from './schemas/persona.schema';
import {
  Body,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentWorkspace, WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CreateModelCommand } from './commands/impl/create-model.command';
import { DeleteModelCommand } from './commands/impl/delete-model.command';
import { UpdateModelCommand } from './commands/impl/update-model.command';
import type { Model, ModelDetail, ModelSummary, Persona } from './models/model';
import { type PersonaPreview, PreviewPersonaQuery } from './queries/impl/preview-persona.query';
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
  listModels(
    @CurrentWorkspace() workspace: Workspace,
    @Headers(USER_FILTER_HEADER) filterUsers: string | undefined,
  ): Promise<ModelSummary[]> {
    return this.queryBus.execute(new ListModelsQuery(selectedWorkspaces(workspace, filterUsers)));
  }

  @Get(':id')
  getModel(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
  ): Promise<ModelDetail> {
    return this.queryBus.execute(new GetModelQuery(modelId, ownerId));
  }

  @Post()
  createModel(
    @WorkspaceOwnerId() ownerId: string,
    @Body({ schema: newModelSchema }) newModel: NewModel,
  ): Promise<Model> {
    return this.commandBus.execute(new CreateModelCommand(newModel, ownerId));
  }

  @Patch(':id')
  updateModel(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Body({ schema: modelChangesSchema }) changes: ModelChanges,
  ): Promise<Model> {
    return this.commandBus.execute(new UpdateModelCommand(modelId, ownerId, changes));
  }

  @Post(':id/personas/preview')
  @HttpCode(HttpStatus.OK)
  previewPersona(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Body({ schema: personaPreviewSchema }) input: PersonaPreviewInput,
  ): Promise<PersonaPreview> {
    return this.queryBus.execute(new PreviewPersonaQuery(modelId, ownerId, input));
  }

  @Post(':id/personas')
  createPersona(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Body({ schema: personaDraftSchema }) draft: PersonaDraft,
  ): Promise<Persona> {
    return this.commandBus.execute(new SavePersonaCommand(modelId, ownerId, { draft }));
  }

  @Patch(':id/personas/:personaId')
  editPersona(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Param('personaId', ParseUUIDPipe) personaId: string,
    @Body({ schema: personaPatchSchema }) patch: PersonaPatch,
  ): Promise<Persona> {
    return this.commandBus.execute(new SavePersonaCommand(modelId, ownerId, { patch, personaId }));
  }

  @Delete(':id/personas/:personaId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deletePersona(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
    @Param('personaId', ParseUUIDPipe) personaId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeletePersonaCommand(modelId, ownerId, personaId));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteModel(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) modelId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteModelCommand(modelId, ownerId));
  }
}
