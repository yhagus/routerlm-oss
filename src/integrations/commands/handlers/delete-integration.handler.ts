import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeys, integrations } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { integrationOwnedBy } from '@/integrations/models/integration-exists';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { DeleteIntegrationCommand } from '@/integrations/commands/impl/delete-integration.command';

@CommandHandler(DeleteIntegrationCommand)
export class DeleteIntegrationHandler implements ICommandHandler<DeleteIntegrationCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ id, userId }: DeleteIntegrationCommand): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [owned] = await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(integrationOwnedBy(id, userId))
        .for('update');
      if (!owned) {
        throw integrationNotFound();
      }
      await tx
        .update(apiKeys)
        .set({ revokedAt: sql`coalesce(${apiKeys.revokedAt}, now())`, encryptedKey: null })
        .where(eq(apiKeys.integrationId, id));
      await tx.delete(integrations).where(eq(integrations.id, id));
    });
    await this.snapshot.changed();
  }
}
