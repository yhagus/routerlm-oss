import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, sql } from 'drizzle-orm';
import { models, modelPersonas } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { ownedBy } from '@/libs/models/workspace-ownership';
import { DeletePersonaCommand } from '@/routing/commands/impl/delete-persona.command';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';

@CommandHandler(DeletePersonaCommand)
export class DeletePersonaHandler implements ICommandHandler<DeletePersonaCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ modelId, userId, personaId }: DeletePersonaCommand): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [model] = await tx
        .update(models)
        .set({
          selectedPersonaId: sql`nullif(${models.selectedPersonaId}, ${personaId}::uuid)`,
          updatedAt: new Date(),
        })
        .where(ownedBy(models, modelId, userId))
        .returning({ kind: models.kind });
      if (!model) throw new NotFoundException('Model not found');
      if (model.kind !== 'chat')
        throw new BadRequestException('Persona is available only for chat Models');
      const [deleted] = await tx
        .delete(modelPersonas)
        .where(and(eq(modelPersonas.modelId, modelId), eq(modelPersonas.id, personaId)))
        .returning({ id: modelPersonas.id });
      if (!deleted) throw new NotFoundException('Persona not found');
    });
    await this.snapshot.changed();
  }
}
