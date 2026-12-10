import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { ApiKeyAuth } from '@/api-keys/providers/api-key-auth';
import {
  assertModelsAllowedToKey,
  assertNoOverlapInList,
  assertWithinModelAllowanceCount,
} from '@/api-keys/models/model-allowances';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import type { IssuedCustomerApiKey } from '@/control-plane/models/customer-api-key';
import {
  assertDirectUpstreamAccessWithinCeiling,
  assertWithinCeiling,
  findCustomerApiKey,
} from '@/control-plane/models/customer-api-keys';
import { CreateCustomerApiKeyCommand } from '@/control-plane/commands/impl/create-customer-api-key.command';

@CommandHandler(CreateCustomerApiKeyCommand)
export class CreateCustomerApiKeyHandler implements ICommandHandler<CreateCustomerApiKeyCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly apiKeyAuth: ApiKeyAuth,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({
    integration,
    newKey,
  }: CreateCustomerApiKeyCommand): Promise<IssuedCustomerApiKey> {
    const allowanceModelIds = [
      ...new Set(newKey.modelAllowances.flatMap(({ modelIds }) => modelIds)),
    ];
    await assertWithinCeiling(this.db, integration, newKey.allowedModelIds);
    await assertWithinCeiling(this.db, integration, allowanceModelIds);
    assertModelsAllowedToKey(newKey.allowedModelIds, allowanceModelIds);
    assertNoOverlapInList(newKey.modelAllowances);
    assertWithinModelAllowanceCount(newKey.modelAllowances.length);
    assertDirectUpstreamAccessWithinCeiling(integration, newKey.directUpstreamAccess);
    const { key, id: keyId, hash } = this.apiKeyAuth.generate();
    const created = await this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(apiKeys)
        .values({
          name: newKey.name ?? newKey.customerId,
          keyId,
          hash,
          integrationId: integration.integrationId,
          customerId: newKey.customerId,
          expiresAt: newKey.expiresAt,
          allowedModelIds: newKey.allowedModelIds,
          directUpstreamAccess: newKey.directUpstreamAccess,
          spendLimit: newKey.spendLimit,
          spendLimitMode: newKey.spendLimitMode,
          requestRate: newKey.requestRate,
          concurrencyLimit: newKey.concurrencyLimit,
        })
        .returning({ id: apiKeys.id });
      if (newKey.modelAllowances.length > 0) {
        await tx.insert(apiKeyAllowances).values(
          newKey.modelAllowances.map((allowance) => ({
            apiKeyId: inserted.id,
            label: allowance.label,
            modelIds: allowance.modelIds,
            spendLimit: allowance.spendLimit,
            requestRate: allowance.requestRate,
            concurrencyLimit: allowance.concurrencyLimit,
          })),
        );
      }
      return inserted;
    });
    await this.snapshot.changed();
    const apiKey = await findCustomerApiKey(this.db, integration.integrationId, created.id);
    return { apiKey, key };
  }
}
