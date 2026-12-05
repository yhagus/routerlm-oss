import { ConflictException } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeys } from '@/db/schemas';
import { ClearResponseCacheCommand } from '@/response-cache/commands/impl/clear-response-cache.command';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import type { ApiKeySummary } from '@/api-keys/models/api-key';
import { selectApiKeySummaries } from '@/api-keys/models/api-key-summaries';
import { assertModelGroupsExist, assertModelsExist } from '@/libs/models/allowed-models';
import { assertUserOwnsKey, findUnrevokedApiKey } from '@/api-keys/models/find-unrevoked-api-key';
import { assertHeldModelsRemainAllowed } from '@/api-keys/models/model-allowances';
import { UpdateApiKeyCommand } from '@/api-keys/commands/impl/update-api-key.command';

const REVOKED_MESSAGE = "A revoked API Key can't be changed.";

@CommandHandler(UpdateApiKeyCommand)
export class UpdateApiKeyHandler implements ICommandHandler<UpdateApiKeyCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly spendLimitFlags: SpendLimitFlags,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ id, changes }: UpdateApiKeyCommand): Promise<ApiKeySummary> {
    assertUserOwnsKey(await findUnrevokedApiKey(this.db, id, REVOKED_MESSAGE));
    if (changes.allowedModelIds) {
      await assertModelsExist(this.db, changes.allowedModelIds);
    }
    if (changes.allowedModelGroupIds) {
      await assertModelGroupsExist(this.db, changes.allowedModelGroupIds);
    }
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: apiKeys.id })
        .from(apiKeys)
        .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
        .for('update');
      if (!current) {
        throw new ConflictException(REVOKED_MESSAGE);
      }
      if (changes.allowedModelIds) {
        await assertHeldModelsRemainAllowed(tx, id, changes.allowedModelIds);
      }
      await tx
        .update(apiKeys)
        .set(changes)
        .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)));
    });
    if (changes.spendLimit !== undefined) {
      await this.spendLimitFlags.recompute(id);
    }
    await this.snapshot.changed();
    if (changes.responseCache === false) {
      await this.commandBus.execute(new ClearResponseCacheCommand(id));
    }
    const [summary] = await selectApiKeySummaries(this.db, eq(apiKeys.id, id));
    return summary;
  }
}
