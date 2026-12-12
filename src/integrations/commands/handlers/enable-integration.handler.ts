import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { EnableIntegrationCommand } from '@/integrations/commands/impl/enable-integration.command';
import { ownedBy } from '@/libs/models/workspace-ownership';

@CommandHandler(EnableIntegrationCommand)
export class EnableIntegrationHandler implements ICommandHandler<EnableIntegrationCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ id, userId }: EnableIntegrationCommand): Promise<void> {
    const enabled = await this.db
      .update(integrations)
      .set({ disabledAt: null })
      .where(ownedBy(integrations, id, userId))
      .returning({ id: integrations.id });
    if (enabled.length === 0) {
      throw integrationNotFound();
    }
    await this.snapshot.changed();
  }
}
