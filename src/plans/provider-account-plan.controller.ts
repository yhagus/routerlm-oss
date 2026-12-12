import { HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { ProviderAccount } from '@/upstream/models/provider-account';
import { RequireOwnedProviderAccountQuery } from '@/upstream/queries/impl/require-owned-provider-account.query';
import type { User } from '@/users/models/user';
import { ReadProviderAccountPlanCommand } from './commands/impl/read-provider-account-plan.command';
import { ReadProviderPlanCoverageCommand } from './commands/impl/read-provider-plan-coverage.command';

@DashboardController('provider-accounts')
export class ProviderAccountPlanController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':id/plan')
  @HttpCode(HttpStatus.OK)
  async readPlanNow(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<ProviderAccount> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, user.id));
    const account = await this.commandBus.execute(
      new ReadProviderAccountPlanCommand(providerAccountId),
    );
    await this.commandBus.execute(new ReadProviderPlanCoverageCommand(account.providerId));
    return account;
  }
}
