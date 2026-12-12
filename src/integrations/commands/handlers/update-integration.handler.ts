import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { assertModelGroupsExist, assertModelsExist } from '@/libs/models/allowed-models';
import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import type { IntegrationSummary } from '@/integrations/models/integration';
import { integrationOwnedBy } from '@/integrations/models/integration-exists';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { selectIntegrationSummaries } from '@/integrations/models/integration-summaries';
import { UpdateIntegrationCommand } from '@/integrations/commands/impl/update-integration.command';

@CommandHandler(UpdateIntegrationCommand)
export class UpdateIntegrationHandler implements ICommandHandler<UpdateIntegrationCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ id, userId, changes }: UpdateIntegrationCommand): Promise<IntegrationSummary> {
    if (changes.allowedModelIds) {
      await assertModelsExist(this.db, userId, changes.allowedModelIds);
    }
    if (changes.allowedModelGroupIds) {
      await assertModelGroupsExist(this.db, userId, changes.allowedModelGroupIds);
    }
    const updated = await this.db
      .update(integrations)
      .set(changes)
      .where(integrationOwnedBy(id, userId))
      .returning({ id: integrations.id });
    if (updated.length === 0) {
      throw integrationNotFound();
    }
    await this.snapshot.changed();
    const [summary] = await selectIntegrationSummaries(this.db, eq(integrations.id, id));
    return summary;
  }
}
