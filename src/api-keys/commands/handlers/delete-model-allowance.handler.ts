import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import {
  deleteModelAllowanceOfKey,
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

  async execute({ apiKeyId, userId, allowanceId }: DeleteModelAllowanceCommand): Promise<void> {
    assertUserOwnsKey(
      await findUnrevokedApiKey(this.db, apiKeyId, userId, MODEL_ALLOWANCE_REVOKED_MESSAGE),
    );
    await this.db.transaction(async (tx) => {
      const key = await lockKeyForAllowanceWrite(tx, apiKeyId);
      await deleteModelAllowanceOfKey(
        tx,
        key,
        allowanceId,
        () => new NotFoundException(MODEL_ALLOWANCE_NOT_FOUND_MESSAGE),
      );
    });
    await this.spendLimitFlags.forgetAllowance(allowanceId);
    await this.snapshot.changed();
  }
}
