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
  listProviderAccounts(@CurrentUser() user: User): Promise<ListedProviderAccount[]> {
    return this.queryBus.execute(new ListProviderAccountsQuery(user.id));
  }

  @Post()
  createProviderAccount(
    @CurrentUser() user: User,
    @Body({ schema: newProviderAccountSchema }) newAccount: NewProviderAccount,
  ): Promise<ProviderAccount> {
    return this.commandBus.execute(new CreateProviderAccountCommand(newAccount, user.id));
  }

  @Patch(':id')
  updateProviderAccount(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
    @Body({ schema: providerAccountChangesSchema }) changes: ProviderAccountChanges,
  ): Promise<ProviderAccount> {
    return this.commandBus.execute(
      new UpdateProviderAccountCommand(providerAccountId, user.id, changes),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteProviderAccount(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<void> {
    return this.commandBus.execute(new DeleteProviderAccountCommand(providerAccountId, user.id));
  }
}
