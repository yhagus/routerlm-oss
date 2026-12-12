import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import { ApiKeyAuth } from '@/api-keys/providers/api-key-auth';
import { API_KEY_CIPHER_PURPOSE, type CreatedApiKey } from '@/api-keys/models/api-key';
import { assertModelGroupsExist, assertModelsExist } from '@/libs/models/allowed-models';
import {
  assertTargetsAllowedToKey,
  combinedTargetsOf,
  assertWithinModelAllowanceCount,
  UNKNOWN_MODEL_GROUP_MESSAGE,
} from '@/api-keys/models/model-allowances';
import { selectApiKeySummaries } from '@/api-keys/models/api-key-summaries';
import { CreateApiKeyCommand } from '@/api-keys/commands/impl/create-api-key.command';

@CommandHandler(CreateApiKeyCommand)
export class CreateApiKeyHandler implements ICommandHandler<CreateApiKeyCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly apiKeyAuth: ApiKeyAuth,
    private readonly snapshot: SnapshotService,
    private readonly keyCipher: ProviderKeyCipher,
  ) {}

  async execute({ newKey, ownerId, actorId }: CreateApiKeyCommand): Promise<CreatedApiKey> {
    const allowanceTargets = combinedTargetsOf(newKey.modelAllowances);
    await assertModelsExist(this.db, ownerId, newKey.allowedModelIds);
    await assertModelGroupsExist(this.db, ownerId, newKey.allowedModelGroupIds);
    await assertModelsExist(
      this.db,
      ownerId,
      allowanceTargets.modelIds,
      'Unknown Model in modelIds',
    );
    await assertModelGroupsExist(
      this.db,
      ownerId,
      allowanceTargets.modelGroupIds,
      UNKNOWN_MODEL_GROUP_MESSAGE,
    );
    const { key, id: keyId, hash } = this.apiKeyAuth.generate();
    const created = await this.db.transaction(async (tx) => {
      assertTargetsAllowedToKey(newKey, allowanceTargets);
      assertWithinModelAllowanceCount(newKey.modelAllowances.length);
      const [inserted] = await tx
        .insert(apiKeys)
        .values({
          name: newKey.name,
          keyId,
          hash,
          encryptedKey: this.keyCipher.encrypt(key, API_KEY_CIPHER_PURPOSE),
          userId: ownerId,
          createdById: actorId,
          expiresAt: newKey.expiresAt,
          allowedModelIds: newKey.allowedModelIds,
          allowedModelGroupIds: newKey.allowedModelGroupIds,
          directUpstreamAccess: newKey.directUpstreamAccess,
          spendLimit: newKey.spendLimit,
          spendLimitMode: newKey.spendLimitMode,
          requestRate: newKey.requestRate,
          concurrencyLimit: newKey.concurrencyLimit,
          responseCache: newKey.responseCache,
        })
        .returning({ id: apiKeys.id });
      if (newKey.modelAllowances.length > 0) {
        await tx.insert(apiKeyAllowances).values(
          newKey.modelAllowances.map((allowance) => ({
            apiKeyId: inserted.id,
            label: allowance.label,
            modelIds: allowance.modelIds,
            modelGroupIds: allowance.modelGroupIds,
            spendLimit: allowance.spendLimit,
            requestRate: allowance.requestRate,
            concurrencyLimit: allowance.concurrencyLimit,
            priority: allowance.priority,
          })),
        );
      }
      return inserted;
    });
    await this.snapshot.changed();
    const [summary] = await selectApiKeySummaries(this.db, eq(apiKeys.id, created.id));
    return { ...summary, key };
  }
}
