import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import { ListCatalogProvidersQuery } from './queries/impl/list-catalog-providers.query';
import { AddCatalogProvidersCommand } from './commands/impl/add-catalog-providers.command';
import { catalogSelectionSchema, type CatalogSelection } from './schemas/catalog-selection.schema';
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
import { CurrentWorkspace, WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import type { Workspace } from '@/auth/models/workspace';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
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
  listProviders(@WorkspaceOwnerId() ownerId: string): Promise<Provider[]> {
    return this.queryBus.execute(new ListProvidersQuery(ownerId));
  }

  @Get('catalog')
  @MaintainerOnly()
  listCatalogProviders() {
    return this.queryBus.execute(new ListCatalogProvidersQuery());
  }

  @Post('catalog')
  @MaintainerOnly()
  addCatalogProviders(@Body({ schema: catalogSelectionSchema }) selection: CatalogSelection) {
    return this.commandBus.execute(new AddCatalogProvidersCommand(selection.slugs));
  }

  @Post()
  createProvider(
    @CurrentWorkspace() workspace: Workspace,
    @Body({ schema: newProviderSchema }) newProvider: NewProvider,
  ): Promise<Provider> {
    return this.commandBus.execute(new CreateProviderCommand(newProvider, workspace));
  }

  @Patch(':id')
  updateProvider(
    @CurrentWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) providerId: string,
    @Body({ schema: providerChangesSchema }) changes: ProviderChanges,
  ): Promise<Provider> {
    return this.commandBus.execute(new UpdateProviderCommand(providerId, workspace, changes));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteProvider(
    @CurrentWorkspace() workspace: Workspace,
    @Param('id', ParseUUIDPipe) providerId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteProviderCommand(providerId, workspace));
  }
}
