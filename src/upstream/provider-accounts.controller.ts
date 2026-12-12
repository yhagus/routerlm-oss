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
import { WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { CreateProviderAccountCommand } from './commands/impl/create-provider-account.command';
import { DeleteProviderAccountCommand } from './commands/impl/delete-provider-account.command';
import { UpdateProviderAccountCommand } from './commands/impl/update-provider-account.command';
import type { ProviderAccount } from './models/provider-account';
import {
  type ListedProviderAccount,
  ListProviderAccountsQuery,
} from './queries/impl/list-provider-accounts.query';
import {
  type NewProviderAccount,
  newProviderAccountSchema,
  type ProviderAccountChanges,
  providerAccountChangesSchema,
} from './schemas/upstream.schema';

@DashboardController('provider-accounts')
export class ProviderAccountsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listProviderAccounts(@WorkspaceOwnerId() ownerId: string): Promise<ListedProviderAccount[]> {
    return this.queryBus.execute(new ListProviderAccountsQuery(ownerId));
  }

  @Post()
  createProviderAccount(
    @WorkspaceOwnerId() ownerId: string,
    @Body({ schema: newProviderAccountSchema }) newAccount: NewProviderAccount,
  ): Promise<ProviderAccount> {
    return this.commandBus.execute(new CreateProviderAccountCommand(newAccount, ownerId));
  }

  @Patch(':id')
  updateProviderAccount(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
    @Body({ schema: providerAccountChangesSchema }) changes: ProviderAccountChanges,
  ): Promise<ProviderAccount> {
    return this.commandBus.execute(
      new UpdateProviderAccountCommand(providerAccountId, ownerId, changes),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteProviderAccount(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteProviderAccountCommand(providerAccountId, ownerId));
  }
}
