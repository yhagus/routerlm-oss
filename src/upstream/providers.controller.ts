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
import { CreateProviderCommand } from './commands/impl/create-provider.command';
import { DeleteProviderCommand } from './commands/impl/delete-provider.command';
import { UpdateProviderCommand } from './commands/impl/update-provider.command';
import type { Provider } from './models/provider';
import { ListProvidersQuery } from './queries/impl/list-providers.query';
import {
  type NewProvider,
  newProviderSchema,
  type ProviderChanges,
  providerChangesSchema,
} from './schemas/upstream.schema';

@DashboardController('providers')
export class ProvidersController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listProviders(@CurrentUser() user: User): Promise<Provider[]> {
    return this.queryBus.execute(new ListProvidersQuery(user.id));
  }

  @Post()
  createProvider(
    @CurrentUser() user: User,
    @Body({ schema: newProviderSchema }) newProvider: NewProvider,
  ): Promise<Provider> {
    return this.commandBus.execute(new CreateProviderCommand(newProvider, user));
  }

  @Patch(':id')
  updateProvider(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerId: string,
    @Body({ schema: providerChangesSchema }) changes: ProviderChanges,
  ): Promise<Provider> {
    return this.commandBus.execute(new UpdateProviderCommand(providerId, user, changes));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteProvider(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteProviderCommand(providerId, user));
  }
}
