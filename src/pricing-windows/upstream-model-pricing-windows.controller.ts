import { Body, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
import { ReplaceUpstreamModelPricingWindowsCommand } from './commands/impl/replace-upstream-model-pricing-windows.command';
import type { AttachedPricingWindow } from './models/upstream-model-pricing-windows';
import { ListUpstreamModelPricingWindowsQuery } from './queries/impl/list-upstream-model-pricing-windows.query';
import { type WindowPricesEntry, windowPricesListSchema } from './schemas/pricing-window.schema';

@DashboardController('upstream-models')
export class UpstreamModelPricingWindowsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get(':id/pricing-windows')
  listUpstreamModelPricingWindows(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
  ): Promise<AttachedPricingWindow[]> {
    return this.queryBus.execute(
      new ListUpstreamModelPricingWindowsQuery(upstreamModelId, user.id),
    );
  }

  @Put(':id/pricing-windows')
  @MaintainerOnly()
  replaceUpstreamModelPricingWindows(
    @Param('id', ParseUUIDPipe) upstreamModelId: string,
    @Body({ schema: windowPricesListSchema }) entries: WindowPricesEntry[],
  ): Promise<AttachedPricingWindow[]> {
    return this.commandBus.execute(
      new ReplaceUpstreamModelPricingWindowsCommand(upstreamModelId, entries),
    );
  }
}
