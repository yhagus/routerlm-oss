import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import {
  deleteModelAllowanceOfKey,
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
      await deleteModelAllowanceOfKey(tx, key, allowanceId, modelAllowanceNotFound);
    });
    await this.spendLimitFlags.forgetAllowance(allowanceId);
    await this.snapshot.changed();
  }
}
