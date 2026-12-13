import { ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { models, modelPersonas } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { hasPostgresErrorCode, UNIQUE_VIOLATION } from '@/libs/models/postgres-errors';
import { requireChatModel } from '@/routing/models/require-chat-model';
import { ownedBy } from '@/libs/models/workspace-ownership';
import { SavePersonaCommand } from '@/routing/commands/impl/save-persona.command';
import type { Persona } from '@/routing/models/model';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';

@CommandHandler(SavePersonaCommand)
export class SavePersonaHandler implements ICommandHandler<SavePersonaCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ modelId, userId, change }: SavePersonaCommand): Promise<Persona> {
    let saved: Persona;
    try {
      saved = await this.db.transaction(async (tx) => {
        const [model] = await tx
          .select({ kind: models.kind })
          .from(models)
          .where(ownedBy(models, modelId, userId))
          .for('update');
        requireChatModel(model);
        const belongsToModel = eq(modelPersonas.modelId, modelId);
        if ('personaId' in change) {
          const [updated] = await tx
            .update(modelPersonas)
            .set(change.patch)
            .where(and(belongsToModel, eq(modelPersonas.id, change.personaId)))
            .returning();
          if (!updated) throw new NotFoundException('Persona not found');
          return updated;
        }
        if ((await tx.$count(modelPersonas, belongsToModel)) >= 50) {
          throw new ConflictException('A Model can have at most 50 custom Personas');
        }
        const [created] = await tx
          .insert(modelPersonas)
          .values({ ...change.draft, modelId })
          .returning();
        return created;
      });
    } catch (error) {
      if (hasPostgresErrorCode(error, UNIQUE_VIOLATION))
        throw new ConflictException('A Persona with this name already exists');
      throw error;
    }
    if ('personaId' in change) await this.snapshot.changed();
    return saved;
  }
}
