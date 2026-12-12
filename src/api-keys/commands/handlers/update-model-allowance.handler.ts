import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { assertModelGroupsExist, assertModelsExist } from '@/libs/models/allowed-models';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import type { ModelAllowanceSummary } from '@/api-keys/models/api-key';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import {
  lockKeyForAllowanceWrite,
  MODEL_ALLOWANCE_NOT_FOUND_MESSAGE,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
  UNKNOWN_MODEL_GROUP_MESSAGE,
  updateModelAllowanceOfKey,
} from '@/api-keys/models/model-allowances';
import { selectModelAllowanceSummary } from '@/api-keys/models/model-allowance-summaries';
import { UpdateModelAllowanceCommand } from '@/api-keys/commands/impl/update-model-allowance.command';

@CommandHandler(UpdateModelAllowanceCommand)
export class UpdateModelAllowanceHandler implements ICommandHandler<UpdateModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({
    apiKeyId,
    userId,
    allowanceId,
    changes,
    addToAllowedModels,
  }: UpdateModelAllowanceCommand): Promise<ModelAllowanceSummary> {
    assertUserOwnsKey(
      await findUnrevokedApiKey(this.db, apiKeyId, userId, MODEL_ALLOWANCE_REVOKED_MESSAGE),
    );
    if (changes.modelIds) {
      await assertModelsExist(this.db, userId, changes.modelIds, 'Unknown Model in modelIds');
    }
    if (changes.modelGroupIds) {
      await assertModelGroupsExist(
        this.db,
        userId,
        changes.modelGroupIds,
        UNKNOWN_MODEL_GROUP_MESSAGE,
      );
    }
    await this.db.transaction(async (tx) => {
      const key = await lockKeyForAllowanceWrite(tx, apiKeyId);
      await updateModelAllowanceOfKey(
        tx,
        key,
        allowanceId,
        { changes, addToAllowedModels },
        () => new NotFoundException(MODEL_ALLOWANCE_NOT_FOUND_MESSAGE),
      );
    });
    if (changes.spendLimit !== undefined) {
      await this.spendLimitFlags.recomputeAllowance(allowanceId);
    }
    await this.snapshot.changed();
    return selectModelAllowanceSummary(this.db, allowanceId);
  }
}
