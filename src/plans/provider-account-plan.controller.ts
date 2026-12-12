import { HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { ProviderAccount } from '@/upstream/models/provider-account';
import { RequireOwnedProviderAccountQuery } from '@/upstream/queries/impl/require-owned-provider-account.query';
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
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<ProviderAccount> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, ownerId));
    const account = await this.commandBus.execute(
      new ReadProviderAccountPlanCommand(providerAccountId),
    );
    await this.commandBus.execute(new ReadProviderPlanCoverageCommand(account.providerId));
    return account;
  }
}
