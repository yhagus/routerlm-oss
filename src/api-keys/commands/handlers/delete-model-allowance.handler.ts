import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import {
  allowedModelsWithout,
  lockKeyForAllowanceWrite,
  MODEL_ALLOWANCE_NOT_FOUND_MESSAGE,
  MODEL_ALLOWANCE_REVOKED_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { DeleteModelAllowanceCommand } from '@/api-keys/commands/impl/delete-model-allowance.command';

@CommandHandler(DeleteModelAllowanceCommand)
export class DeleteModelAllowanceHandler implements ICommandHandler<DeleteModelAllowanceCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
  ) {}

  async execute({ apiKeyId, allowanceId }: DeleteModelAllowanceCommand): Promise<void> {
    assertUserOwnsKey(
      await findUnrevokedApiKey(this.db, apiKeyId, MODEL_ALLOWANCE_REVOKED_MESSAGE),
    );
    await this.db.transaction(async (tx) => {
      const key = await lockKeyForAllowanceWrite(tx, apiKeyId);
      const [existing] = await tx
        .select({
          modelIds: apiKeyAllowances.modelIds,
          modelGroupIds: apiKeyAllowances.modelGroupIds,
        })
        .from(apiKeyAllowances)
        .where(and(eq(apiKeyAllowances.id, allowanceId), eq(apiKeyAllowances.apiKeyId, apiKeyId)))
        .for('update');
      if (!existing) {
        throw new NotFoundException(MODEL_ALLOWANCE_NOT_FOUND_MESSAGE);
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
