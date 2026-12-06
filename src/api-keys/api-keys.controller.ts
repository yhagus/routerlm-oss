import { CurrentUser } from '@nestjs/authentication';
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
import type { User } from '@/users/models/user';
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
    @Query({ schema: apiKeyListQuerySchema }) filter: ApiKeyListQuery,
  ): Promise<ApiKeySummary[]> {
    return this.queryBus.execute(new ListApiKeysQuery(filter));
  }

  @Get('model-choices')
  listModelChoices(): Promise<ModelChoice[]> {
    return this.queryBus.execute(new ListModelChoicesQuery());
  }

  @Post()
  createApiKey(
    @Body({ schema: newApiKeyWithModelAllowancesSchema }) newKey: NewApiKeyWithModelAllowances,
    @CurrentUser() creator: User,
  ): Promise<CreatedApiKey> {
    return this.commandBus.execute(new CreateApiKeyCommand(newKey, creator.id));
  }

  @Get(':id/key')
  revealApiKey(@Param('id', ParseUUIDPipe) id: string): Promise<{ key: string }> {
    return this.queryBus.execute(new RevealApiKeyQuery(id));
  }

  @Patch(':id')
  updateApiKey(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: apiKeyChangesSchema }) changes: ApiKeyChanges,
  ): Promise<ApiKeySummary> {
    return this.commandBus.execute(new UpdateApiKeyCommand(id, changes));
  }

  @Post(':id/rotate')
  rotateApiKey(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() rotator: User,
  ): Promise<CreatedApiKey> {
    return this.commandBus.execute(new RotateApiKeyCommand(id, rotator.id));
  }

  @Post(':id/allowances')
  createModelAllowance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: modelAllowanceCreationSchema })
    { allowance, addToAllowedModels }: ModelAllowanceCreation,
  ): Promise<ModelAllowanceSummary> {
    return this.commandBus.execute(
      new CreateModelAllowanceCommand(id, allowance, addToAllowedModels),
    );
  }

  @Patch(':id/allowances/:allowanceId')
  updateModelAllowance(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allowanceId', ParseUUIDPipe) allowanceId: string,
    @Body({ schema: modelAllowanceUpdateSchema }) {
      changes,
      addToAllowedModels,
    }: ModelAllowanceUpdate,
  ): Promise<ModelAllowanceSummary> {
    return this.commandBus.execute(
      new UpdateModelAllowanceCommand(id, allowanceId, changes, addToAllowedModels),
    );
  }

  @Delete(':id/allowances/:allowanceId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteModelAllowance(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('allowanceId', ParseUUIDPipe) allowanceId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteModelAllowanceCommand(id, allowanceId));
  }

  @Get(':id/rotations')
  listApiKeyRotations(@Param('id', ParseUUIDPipe) id: string): Promise<ApiKeyRotation[]> {
    return this.queryBus.execute(new ListApiKeyRotationsQuery(id));
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeApiKey(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.commandBus.execute(new RevokeApiKeyCommand(id));
  }

  @Post(':id/response-cache/clear')
  @HttpCode(HttpStatus.NO_CONTENT)
  clearResponseCache(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.commandBus.execute(new ClearResponseCacheCommand(id));
  }
}
