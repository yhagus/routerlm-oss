import { NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { upstreamModels } from '@/db/schemas';
import {
  type AttachedPricingWindow,
  readPricingWindowsOf,
} from '@/pricing-windows/models/upstream-model-pricing-windows';
import { upstreamModelVisibleTo } from '@/upstream/models/workspace-scope';
import { ListUpstreamModelPricingWindowsQuery } from '@/pricing-windows/queries/impl/list-upstream-model-pricing-windows.query';

@QueryHandler(ListUpstreamModelPricingWindowsQuery)
export class ListUpstreamModelPricingWindowsHandler implements IQueryHandler<ListUpstreamModelPricingWindowsQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({
    upstreamModelId,
    userId,
  }: ListUpstreamModelPricingWindowsQuery): Promise<AttachedPricingWindow[]> {
    const [upstreamModel] = await this.db
      .select({ id: upstreamModels.id })
      .from(upstreamModels)
      .where(and(eq(upstreamModels.id, upstreamModelId), upstreamModelVisibleTo(userId)));
    if (!upstreamModel) {
      throw new NotFoundException('Upstream Model not found');
    }
    return readPricingWindowsOf(this.db, upstreamModelId);
  }
}
