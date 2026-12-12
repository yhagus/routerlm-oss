import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { apiKeyAllowances } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { assertModelGroupsExist, assertModelsExist } from '@/libs/models/allowed-models';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import type { ModelAllowanceSummary } from '@/api-keys/models/api-key';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import {
  appendToAllowedModels,
  assertTargetsAllowedToKey,
  assertUnderModelAllowanceLimit,
  lockKeyForAllowanceWrite,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
  UNKNOWN_MODEL_GROUP_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { selectModelAllowanceSummary } from '@/api-keys/models/model-allowance-summaries';
import { CreateModelAllowanceCommand } from '@/api-keys/commands/impl/create-model-allowance.command';

@CommandHandler(CreateModelAllowanceCommand)
export class CreateModelAllowanceHandler implements ICommandHandler<CreateModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    apiKeyId,
    userId,
    allowance,
    addToAllowedModels,
  }: CreateModelAllowanceCommand): Promise<ModelAllowanceSummary> {
    assertUserOwnsKey(
      await findUnrevokedApiKey(this.db, apiKeyId, userId, MODEL_ALLOWANCE_REVOKED_MESSAGE),
    );
    await assertModelsExist(this.db, userId, allowance.modelIds, 'Unknown Model in modelIds');
    await assertModelGroupsExist(
      this.db,
      userId,
      allowance.modelGroupIds,
      UNKNOWN_MODEL_GROUP_MESSAGE,
    );
    const created = await this.db.transaction(async (tx) => {
      const key = await lockKeyForAllowanceWrite(tx, apiKeyId);
      const allowed = addToAllowedModels ? await appendToAllowedModels(tx, key, allowance) : key;
      assertTargetsAllowedToKey(allowed, allowance);
      await assertUnderModelAllowanceLimit(tx, apiKeyId);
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
          priority: allowance.priority,
        })
        .returning({ id: apiKeyAllowances.id });
      return row;
    });
    await this.spendLimitFlags.recomputeAllowance(created.id);
    await this.snapshot.changed();
    return selectModelAllowanceSummary(this.db, created.id);
  }
}
