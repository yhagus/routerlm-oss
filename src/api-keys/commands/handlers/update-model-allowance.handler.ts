import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { apiKeyAllowances } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { assertModelsExist } from '@/libs/models/allowed-models';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import type { ModelAllowanceSummary } from '@/api-keys/models/api-key';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import {
  appendToAllowedModels,
  assertModelsAllowedToKey,
  assertNoOverlap,
  lockKeyForAllowanceWrite,
  MODEL_ALLOWANCE_NOT_FOUND_MESSAGE,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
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
    allowanceId,
    changes,
    addToAllowedModels,
  }: UpdateModelAllowanceCommand): Promise<ModelAllowanceSummary> {
    assertUserOwnsKey(
      await findUnrevokedApiKey(this.db, apiKeyId, MODEL_ALLOWANCE_REVOKED_MESSAGE),
    );
    if (changes.modelIds) {
      await assertModelsExist(this.db, changes.modelIds, 'Unknown Model in modelIds');
    }
    await this.db.transaction(async (tx) => {
      const key = await lockKeyForAllowanceWrite(tx, apiKeyId);
      const [existing] = await tx
        .select({ id: apiKeyAllowances.id })
        .from(apiKeyAllowances)
        .where(and(eq(apiKeyAllowances.id, allowanceId), eq(apiKeyAllowances.apiKeyId, apiKeyId)))
        .for('update');
      if (!existing) {
        throw new NotFoundException(MODEL_ALLOWANCE_NOT_FOUND_MESSAGE);
      }
      const allowedModelIds = addToAllowedModels
        ? await appendToAllowedModels(tx, key, changes.modelIds ?? [])
        : key.allowedModelIds;
      if (changes.modelIds) {
        assertModelsAllowedToKey(allowedModelIds, changes.modelIds);
        await assertNoOverlap(tx, apiKeyId, changes.modelIds, allowanceId);
      }
      await tx.update(apiKeyAllowances).set(changes).where(eq(apiKeyAllowances.id, allowanceId));
    });
    if (changes.spendLimit !== undefined) {
      await this.spendLimitFlags.recomputeAllowance(allowanceId);
    }
    await this.snapshot.changed();
    return selectModelAllowanceSummary(this.db, allowanceId);
  }
}
