import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providers, routes, upstreamModels } from '@/db/schemas';
import { attachedPricingWindowNames } from '@/pricing-windows/models/upstream-model-pricing-windows';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  assertProtocolsFitProvider,
  assertProviderServesKind,
  assertServiceTiersFitProvider,
  toUpstreamModelWriteError,
  type UpstreamModel,
} from '@/upstream/models/upstream-model';
import { assertMayChange } from '@/upstream/models/workspace-scope';
import { UpdateUpstreamModelCommand } from '@/upstream/commands/impl/update-upstream-model.command';

@CommandHandler(UpdateUpstreamModelCommand)
export class UpdateUpstreamModelHandler implements ICommandHandler<UpdateUpstreamModelCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({
    upstreamModelId,
    workspace,
    changes,
  }: UpdateUpstreamModelCommand): Promise<UpstreamModel> {
    let updated: UpstreamModel | undefined;
    try {
      updated = await this.db.transaction(async (tx) => {
        const [stored] = await tx
          .select({
            userId: upstreamModels.userId,
            kind: upstreamModels.kind,
            protocols: upstreamModels.protocols,
            serviceTiers: upstreamModels.serviceTiers,
            tierPrices: upstreamModels.tierPrices,
            serviceTierValues: providers.serviceTierValues,
            endpoints: providers.endpoints,
          })
          .from(upstreamModels)
          .innerJoin(providers, eq(providers.id, upstreamModels.providerId))
          .where(eq(upstreamModels.id, upstreamModelId))
          .for('update', { of: upstreamModels });
        if (!stored) {
          return undefined;
        }
        assertMayChange(stored.userId, workspace, 'Upstream Model');

        if (changes.kind !== undefined && changes.kind !== stored.kind) {
          assertProviderServesKind(changes.kind, stored.endpoints);
          const [usedByRoute] = await tx
            .select({ id: routes.id })
            .from(routes)
            .where(eq(routes.upstreamModelId, upstreamModelId))
            .limit(1);
          if (usedByRoute) {
            throw new BadRequestException(
              "Routes use this Upstream Model, so its Kind can't change; remove them first",
            );
          }
          const pricingWindowNames = await attachedPricingWindowNames(tx, upstreamModelId);
          if (pricingWindowNames.length > 0) {
            throw new BadRequestException(
              `The Pricing Windows ${pricingWindowNames.join(', ')} give this Upstream Model Window Prices, so its Kind can't change; detach them first`,
            );
          }
        }
        assertProtocolsFitProvider(
          {
            kind: changes.kind ?? stored.kind,
            protocols: changes.protocols ?? stored.protocols,
          },
          stored.endpoints,
        );
        assertServiceTiersFitProvider(
          {
            serviceTiers: changes.serviceTiers ?? stored.serviceTiers,
            tierPrices: changes.tierPrices ?? stored.tierPrices,
          },
          stored.serviceTierValues,
        );
        const [row] = await tx
          .update(upstreamModels)
          .set(changes)
          .where(eq(upstreamModels.id, upstreamModelId))
          .returning();
        return row;
      });
    } catch (error) {
      throw toUpstreamModelWriteError(error, changes.upstreamModelId);
    }
    if (!updated) {
      throw new NotFoundException('Upstream Model not found');
    }
    await this.snapshot.changed();
    return updated;
  }
}
