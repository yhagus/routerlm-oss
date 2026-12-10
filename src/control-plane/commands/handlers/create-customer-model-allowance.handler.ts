import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { apiKeyAllowances } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import {
  appendToAllowedModels,
  assertNoOverlap,
  assertTargetsAllowedToKey,
  assertUnderModelAllowanceLimit,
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
  findModelAllowance,
  lockCustomerApiKeyForAllowanceWrite,
} from '@/control-plane/models/model-allowances';
import { CreateCustomerModelAllowanceCommand } from '@/control-plane/commands/impl/create-customer-model-allowance.command';

@CommandHandler(CreateCustomerModelAllowanceCommand)
export class CreateCustomerModelAllowanceHandler implements ICommandHandler<CreateCustomerModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    integration,
    apiKeyId,
    allowance,
    addToAllowedModels,
  }: CreateCustomerModelAllowanceCommand): Promise<ModelAllowance> {
    const { integrationId } = integration;
    await findUnrevokedCustomerApiKey(
      this.db,
      integrationId,
      apiKeyId,
      MODEL_ALLOWANCE_REVOKED_MESSAGE,
    );
    await assertWithinCeiling(this.db, integration, allowance.modelIds);
    await assertModelGroupsWithinCeiling(this.db, integration, allowance.modelGroupIds);
    const created = await this.db.transaction(async (tx) => {
      const key = await lockCustomerApiKeyForAllowanceWrite(tx, integrationId, apiKeyId);
      const allowed = addToAllowedModels ? await appendToAllowedModels(tx, key, allowance) : key;
      assertTargetsAllowedToKey(allowed, allowance);
      await assertUnderModelAllowanceLimit(tx, apiKeyId);
      await assertNoOverlap(tx, apiKeyId, allowance);
      const [row] = await tx
        .insert(apiKeyAllowances)
        .values({
          apiKeyId,
          label: allowance.label,
          modelIds: allowance.modelIds,
          modelGroupIds: allowance.modelGroupIds,
          spendLimit: allowance.spendLimit,
          requestRate: allowance.requestRate,
          concurrencyLimit: allowance.concurrencyLimit,
        })
        .returning({ id: apiKeyAllowances.id });
      return row;
    });
    await this.spendLimitFlags.recomputeAllowance(created.id);
    await this.snapshot.changed();
    return findModelAllowance(this.db, apiKeyId, created.id);
  }
}
