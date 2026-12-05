import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import { assertHeldModelsRemainAllowed } from '@/api-keys/models/model-allowances';
import { ControlPlaneError } from '@/control-plane/models/control-plane-error';
import type { CustomerApiKey } from '@/control-plane/models/customer-api-key';
import {
  assertDirectUpstreamAccessWithinCeiling,
  assertWithinCeiling,
  findCustomerApiKey,
  findUnrevokedCustomerApiKey,
} from '@/control-plane/models/customer-api-keys';
import { UpdateCustomerApiKeyCommand } from '@/control-plane/commands/impl/update-customer-api-key.command';

const REVOKED_MESSAGE = "A revoked API Key can't be changed.";

@CommandHandler(UpdateCustomerApiKeyCommand)
export class UpdateCustomerApiKeyHandler implements ICommandHandler<UpdateCustomerApiKeyCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    integration,
    id,
    changes,
  }: UpdateCustomerApiKeyCommand): Promise<CustomerApiKey> {
    const { integrationId } = integration;
    await findUnrevokedCustomerApiKey(this.db, integrationId, id, REVOKED_MESSAGE);
    if (changes.allowedModelIds) {
      await assertWithinCeiling(this.db, integration, changes.allowedModelIds);
    }
    if (changes.directUpstreamAccess !== undefined) {
      assertDirectUpstreamAccessWithinCeiling(integration, changes.directUpstreamAccess);
    }
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: apiKeys.id })
        .from(apiKeys)
        .where(
          and(
            eq(apiKeys.id, id),
            eq(apiKeys.integrationId, integrationId),
            isNull(apiKeys.revokedAt),
          ),
        )
        .for('update');
      if (!current) {
        throw new ControlPlaneError('FAILED_PRECONDITION', REVOKED_MESSAGE);
      }
      if (changes.allowedModelIds) {
        await assertHeldModelsRemainAllowed(tx, id, changes.allowedModelIds);
      }
      await tx
        .update(apiKeys)
        .set(changes)
        .where(
          and(
            eq(apiKeys.id, id),
            eq(apiKeys.integrationId, integrationId),
            isNull(apiKeys.revokedAt),
          ),
        );
    });
    if (changes.spendLimit !== undefined) {
      await this.spendLimitFlags.recompute(id);
    }
    await this.snapshot.changed();
    return findCustomerApiKey(this.db, integrationId, id);
  }
}
