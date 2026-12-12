import { CurrentWorkspace, WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import type { Workspace } from '@/auth/models/workspace';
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
import { ClearResponseCacheCommand } from '@/response-cache/commands/impl/clear-response-cache.command';
import { CreateApiKeyCommand } from './commands/impl/create-api-key.command';
import { CreateModelAllowanceCommand } from './commands/impl/create-model-allowance.command';
import { DeleteModelAllowanceCommand } from './commands/impl/delete-model-allowance.command';
import { RevokeApiKeyCommand } from './commands/impl/revoke-api-key.command';
import { RotateApiKeyCommand } from './commands/impl/rotate-api-key.command';
import { UpdateApiKeyCommand } from './commands/impl/update-api-key.command';
import { UpdateModelAllowanceCommand } from './commands/impl/update-model-allowance.command';
import type {
  ApiKeyRotation,
  ApiKeySummary,
  CreatedApiKey,
  ModelAllowanceSummary,
  ModelChoice,
} from './models/api-key';
import { ListApiKeyRotationsQuery } from './queries/impl/list-api-key-rotations.query';
import { ListApiKeysQuery } from './queries/impl/list-api-keys.query';
import { ListModelChoicesQuery } from './queries/impl/list-model-choices.query';
import { RequireOwnedApiKeyQuery } from './queries/impl/require-owned-api-key.query';
import { RevealApiKeyQuery } from './queries/impl/reveal-api-key.query';
import {
  type ApiKeyChanges,
  apiKeyChangesSchema,
  type ApiKeyListQuery,
  apiKeyListQuerySchema,
} from './schemas/api-key.schema';
import {
  type ModelAllowanceCreation,
  modelAllowanceCreationSchema,
  type ModelAllowanceUpdate,
  modelAllowanceUpdateSchema,
  type NewApiKeyWithModelAllowances,
  newApiKeyWithModelAllowancesSchema,
} from './schemas/model-allowance.schema';

@DashboardController('api-keys')
export class ApiKeysController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listApiKeys(
    @WorkspaceOwnerId() ownerId: string,
    @Query({ schema: apiKeyListQuerySchema }) filter: ApiKeyListQuery,
  ): Promise<ApiKeySummary[]> {
    return this.queryBus.execute(new ListApiKeysQuery(ownerId, filter));
  }

  @Get('model-choices')
  listModelChoices(@WorkspaceOwnerId() ownerId: string): Promise<ModelChoice[]> {
    return this.queryBus.execute(new ListModelChoicesQuery(ownerId));
  }

  @Post()
  createApiKey(
    @Body({ schema: newApiKeyWithModelAllowancesSchema }) newKey: NewApiKeyWithModelAllowances,
    @CurrentWorkspace() { owner, actor }: Workspace,
  ): Promise<CreatedApiKey> {
    return this.commandBus.execute(new CreateApiKeyCommand(newKey, owner.id, actor.id));
  }

  @Get(':id/key')
  revealApiKey(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ key: string }> {
    return this.queryBus.execute(new RevealApiKeyQuery(id, ownerId));
  }

  @Patch(':id')
  updateApiKey(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: apiKeyChangesSchema }) changes: ApiKeyChanges,
  ): Promise<ApiKeySummary> {
    return this.commandBus.execute(new UpdateApiKeyCommand(id, ownerId, changes));
  }

  @Post(':id/rotate')
  rotateApiKey(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentWorkspace() { owner, actor }: Workspace,
  ): Promise<CreatedApiKey> {
    return this.commandBus.execute(new RotateApiKeyCommand(id, owner.id, actor.id));
  }

  @Post(':id/allowances')
  createModelAllowance(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: modelAllowanceCreationSchema })
    { allowance, addToAllowedModels }: ModelAllowanceCreation,
  ): Promise<ModelAllowanceSummary> {
    return this.commandBus.execute(
      new CreateModelAllowanceCommand(id, ownerId, allowance, addToAllowedModels),
    );
  }

  @Patch(':id/allowances/:allowanceId')
  updateModelAllowance(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allowanceId', ParseUUIDPipe) allowanceId: string,
    @Body({ schema: modelAllowanceUpdateSchema }) {
      changes,
      addToAllowedModels,
    }: ModelAllowanceUpdate,
  ): Promise<ModelAllowanceSummary> {
    return this.commandBus.execute(
      new UpdateModelAllowanceCommand(id, ownerId, allowanceId, changes, addToAllowedModels),
    );
  }

  @Delete(':id/allowances/:allowanceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteModelAllowance(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allowanceId', ParseUUIDPipe) allowanceId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteModelAllowanceCommand(id, ownerId, allowanceId));
  }

  @Get(':id/rotations')
  listApiKeyRotations(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ApiKeyRotation[]> {
    return this.queryBus.execute(new ListApiKeyRotationsQuery(id, ownerId));
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeApiKey(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.commandBus.execute(new RevokeApiKeyCommand(id, ownerId));
  }

  @Post(':id/response-cache/clear')
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearResponseCache(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.queryBus.execute(new RequireOwnedApiKeyQuery(id, ownerId));
    await this.commandBus.execute(new ClearResponseCacheCommand(id));
  }
}
