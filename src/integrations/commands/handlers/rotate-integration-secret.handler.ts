import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { integrationRotations, integrations } from '@/db/schemas';
import type { CreatedIntegration } from '@/integrations/models/integration';
import { integrationOwnedBy } from '@/integrations/models/integration-exists';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { selectIntegrationSummaries } from '@/integrations/models/integration-summaries';
import { IntegrationSecretAuth } from '@/integrations/providers/integration-secret-auth';
import { RotateIntegrationSecretCommand } from '@/integrations/commands/impl/rotate-integration-secret.command';

@CommandHandler(RotateIntegrationSecretCommand)
export class RotateIntegrationSecretHandler implements ICommandHandler<RotateIntegrationSecretCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly secretAuth: IntegrationSecretAuth,
  ) {}

  async execute({
    id,
    ownerId,
    actorId,
  }: RotateIntegrationSecretCommand): Promise<CreatedIntegration> {
    const { key: secret, id: keyId, hash } = this.secretAuth.generate();
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ keyId: integrations.keyId })
        .from(integrations)
        .where(integrationOwnedBy(id, ownerId))
        .for('update');
      if (!current) {
        throw integrationNotFound();
      }
      await tx.update(integrations).set({ keyId, hash }).where(eq(integrations.id, id));
      await tx.insert(integrationRotations).values({
        integrationId: id,
        rotatedById: actorId,
        previousKeyId: current.keyId,
        newKeyId: keyId,
      });
    });
    const [summary] = await selectIntegrationSummaries(this.db, eq(integrations.id, id));
    return { ...summary, secret };
  }
}
