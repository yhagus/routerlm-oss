import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { apiKeyAllowances } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import {
  appendToAllowedModels,
  assertHasTargets,
  assertNoOverlap,
  assertTargetsAllowedToKey,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import type { ModelAllowance } from '@/control-plane/models/customer-api-key';
import {
  assertModelGroupsWithinCeiling,
  assertWithinCeiling,
  findUnrevokedCustomerApiKey,
} from '@/control-plane/models/customer-api-keys';
import {
  assertModelAllowanceId,
  findModelAllowance,
  lockCustomerApiKeyForAllowanceWrite,
  modelAllowanceNotFound,
} from '@/control-plane/models/model-allowances';
import { UpdateCustomerModelAllowanceCommand } from '@/control-plane/commands/impl/update-customer-model-allowance.command';

@CommandHandler(UpdateCustomerModelAllowanceCommand)
export class UpdateCustomerModelAllowanceHandler implements ICommandHandler<UpdateCustomerModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    integration,
    apiKeyId,
    allowanceId,
    changes,
    addToAllowedModels,
  }: UpdateCustomerModelAllowanceCommand): Promise<ModelAllowance> {
    const { integrationId } = integration;
    assertModelAllowanceId(allowanceId);
    await findUnrevokedCustomerApiKey(
      this.db,
      integrationId,
      apiKeyId,
      MODEL_ALLOWANCE_REVOKED_MESSAGE,
    );
    if (changes.modelIds) {
      await assertWithinCeiling(this.db, integration, changes.modelIds);
    }
    if (changes.modelGroupIds) {
      await assertModelGroupsWithinCeiling(this.db, integration, changes.modelGroupIds);
    }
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
      assertHasTargets({
        modelIds: changes.modelIds ?? existing.modelIds,
        modelGroupIds: changes.modelGroupIds ?? existing.modelGroupIds,
      });
      const allowed = addToAllowedModels ? await appendToAllowedModels(tx, key, changes) : key;
      assertTargetsAllowedToKey(allowed, changes);
      await assertNoOverlap(tx, apiKeyId, changes, allowanceId);
      await tx.update(apiKeyAllowances).set(changes).where(eq(apiKeyAllowances.id, allowanceId));
    });
    if (changes.spendLimit !== undefined) {
      await this.spendLimitFlags.recomputeAllowance(allowanceId);
    }
    await this.snapshot.changed();
    return findModelAllowance(this.db, apiKeyId, allowanceId);
  }
}
