import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import {
  allowedModelsWithout,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import { findUnrevokedCustomerApiKey } from '@/control-plane/models/customer-api-keys';
import {
  assertModelAllowanceId,
  lockCustomerApiKeyForAllowanceWrite,
  modelAllowanceNotFound,
} from '@/control-plane/models/model-allowances';
import { DeleteCustomerModelAllowanceCommand } from '@/control-plane/commands/impl/delete-customer-model-allowance.command';

@CommandHandler(DeleteCustomerModelAllowanceCommand)
export class DeleteCustomerModelAllowanceHandler implements ICommandHandler<DeleteCustomerModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    integration,
    apiKeyId,
    allowanceId,
  }: DeleteCustomerModelAllowanceCommand): Promise<void> {
    const { integrationId } = integration;
    assertModelAllowanceId(allowanceId);
    await findUnrevokedCustomerApiKey(
      this.db,
      integrationId,
      apiKeyId,
      MODEL_ALLOWANCE_REVOKED_MESSAGE,
    );
    await this.db.transaction(async (tx) => {
      const key = await lockCustomerApiKeyForAllowanceWrite(tx, integrationId, apiKeyId);
      const [existing] = await tx
        .select({
          modelIds: apiKeyAllowances.modelIds,
          modelGroupIds: apiKeyAllowances.modelGroupIds,
        })
        .from(apiKeyAllowances)
        .where(and(eq(apiKeyAllowances.id, allowanceId), eq(apiKeyAllowances.apiKeyId, apiKeyId)))
        .for('update');
      if (!existing) {
        throw modelAllowanceNotFound();
      }
      await tx.delete(apiKeyAllowances).where(eq(apiKeyAllowances.id, allowanceId));
      await tx
        .update(apiKeys)
        .set(allowedModelsWithout(key, existing))
        .where(eq(apiKeys.id, apiKeyId));
    });
    await this.spendLimitFlags.forgetAllowance(allowanceId);
    await this.snapshot.changed();
  }
}
