import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providers, upstreamModels } from '@/db/schemas';
import { ownedBy } from '@/libs/models/workspace-ownership';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { discoveryTarget, incompatible, missingFields } from '@/upstream/models/model-discovery';
import {
  UpsertModelsCommand,
  type ImportCounts,
} from '@/upstream/commands/impl/upsert-models.command';

@CommandHandler(UpsertModelsCommand)
export class UpsertModelsHandler implements ICommandHandler<UpsertModelsCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}
  async execute({ ownerId, input }: UpsertModelsCommand): Promise<ImportCounts> {
    const { providerId, protocol, models } = input;
    const counts = await this.db.transaction(async (tx) => {
      const [provider] = await tx
        .select()
        .from(providers)
        .where(ownedBy(providers, providerId, ownerId))
        .for('update');
      if (!provider) throw new NotFoundException('Custom Provider not found');
      const { endpoint, revision } = discoveryTarget(provider, protocol);
      if (revision !== input.revision)
        throw new ConflictException('Endpoint changed. Fetch models again.');
      const stored = await tx
        .select()
        .from(upstreamModels)
        .where(and(eq(upstreamModels.providerId, providerId), eq(upstreamModels.userId, ownerId)))
        .for('update');
      const existing = new Map(stored.map((row) => [row.upstreamModelId, row]));
      const creates: (typeof upstreamModels.$inferInsert)[] = [];
      let updated = 0;
      for (const model of models) {
        const current = existing.get(model.id);
        if (incompatible(model, endpoint, current))
          throw new BadRequestException(
            `Incompatible model kind for ${model.id}. Fetch models again.`,
          );
        if (!current) {
          const { id, ...metadata } = model;
          creates.push({
            ...metadata,
            userId: ownerId,
            providerId,
            upstreamModelId: id,
            name: model.name ?? id,
            kind: endpoint.kind,
            protocols: [protocol],
            isEnabled: false,
          });
          continue;
        }
        const changes = missingFields(model, current);
        if (Object.keys(changes).length) {
          await tx.update(upstreamModels).set(changes).where(eq(upstreamModels.id, current.id));
          updated++;
        }
      }
      for (let offset = 0; offset < creates.length; offset += 500) {
        await tx.insert(upstreamModels).values(creates.slice(offset, offset + 500));
      }
      return {
        created: creates.length,
        updated,
        unchanged: models.length - creates.length - updated,
      };
    });
    if (counts.created || counts.updated) await this.snapshot.changed();
    return counts;
  }
}
