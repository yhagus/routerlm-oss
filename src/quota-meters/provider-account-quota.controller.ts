import { Body, Delete, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { EndProviderAccountExhaustedCommand } from '@/upstream/commands/impl/end-provider-account-exhausted.command';
import { RequireOwnedProviderAccountQuery } from '@/upstream/queries/impl/require-owned-provider-account.query';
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
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<ProviderAccountQuota> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, ownerId));
    return this.commandBus.execute(new ReadProviderAccountQuotaCommand(providerAccountId));
  }

  @Delete(':id/exhausted')
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearExhausted(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
  ): Promise<void> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, ownerId));
    await this.commandBus.execute(new EndProviderAccountExhaustedCommand(providerAccountId));
  }

  @Post(':id/usage-resets/:resetId/use')
  @HttpCode(HttpStatus.OK)
  async useUsageReset(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) providerAccountId: string,
    @Param('resetId', ParseUUIDPipe) usageResetId: string,
    @Body({ schema: usageResetSpendSchema }) { idempotencyKey }: UsageResetSpend,
  ): Promise<ProviderAccountQuota> {
    await this.queryBus.execute(new RequireOwnedProviderAccountQuery(providerAccountId, ownerId));
    return this.commandBus.execute(
      new UseUsageResetCommand(providerAccountId, usageResetId, idempotencyKey),
    );
  }
}
