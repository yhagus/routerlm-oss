import { Body, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { RequireOwnedProviderAccountQuery } from '@/upstream/queries/impl/require-owned-provider-account.query';
import type { User } from '@/users/models/user';
import { ReadProviderAccountQuotaCommand } from './commands/impl/read-provider-account-quota.command';
import { UseUsageResetCommand } from './commands/impl/use-usage-reset.command';
import type { ProviderAccountQuota } from './models/quota-meter';
import { type UsageResetSpend, usageResetSpendSchema } from './schemas/usage-reset-spend.schema';

@DashboardController('provider-accounts')
export class ProviderAccountQuotaController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':id/quota-reading')
  @HttpCode(HttpStatus.OK)
  async readQuotaNow(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<ProviderAccountQuota> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, user.id));
    return this.commandBus.execute(new ReadProviderAccountQuotaCommand(providerAccountId));
  }

  @Post(':id/usage-resets/:resetId/use')
  @HttpCode(HttpStatus.OK)
  async useUsageReset(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
    @Param('resetId', ParseUUIDPipe) usageResetId: string,
    @Body({ schema: usageResetSpendSchema }) { idempotencyKey }: UsageResetSpend,
  ): Promise<ProviderAccountQuota> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, user.id));
    return this.commandBus.execute(
      new UseUsageResetCommand(providerAccountId, usageResetId, idempotencyKey),
    );
  }
}
