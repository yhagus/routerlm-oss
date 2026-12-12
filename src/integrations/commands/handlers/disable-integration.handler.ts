import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { integrationOwnedBy } from '@/integrations/models/integration-exists';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { DisableIntegrationCommand } from '@/integrations/commands/impl/disable-integration.command';

@CommandHandler(DisableIntegrationCommand)
export class DisableIntegrationHandler implements ICommandHandler<DisableIntegrationCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ id, userId }: DisableIntegrationCommand): Promise<void> {
    const disabled = await this.db
      .update(integrations)
      .set({ disabledAt: sql`coalesce(${integrations.disabledAt}, now())` })
      .where(integrationOwnedBy(id, userId))
      .returning({ id: integrations.id });
    if (disabled.length === 0) {
      throw integrationNotFound();
    }
    await this.snapshot.changed();
  }
}
