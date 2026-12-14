import { ConflictException, NotFoundException } from '@nestjs/common';
import { validateWarmUp } from '@/quota-meters/models/warm-up';
import { WarmUpCommand } from '@/quota-meters/commands/impl/warm-up.command';
import { BackgroundWork } from '@/libs/providers/background-work';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  type ProviderAccount,
  providerAccountColumns,
  storedKey,
} from '@/upstream/models/provider-account';
import { assertPlanChoiceOffered } from '@/upstream/models/plan-choice';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import { UpdateProviderAccountCommand } from '@/upstream/commands/impl/update-provider-account.command';
import { ownedBy } from '@/libs/models/workspace-ownership';

@CommandHandler(UpdateProviderAccountCommand)
export class UpdateProviderAccountHandler implements ICommandHandler<UpdateProviderAccountCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly snapshot: SnapshotService,
    private readonly commands: CommandBus,
    private readonly background: BackgroundWork,
  ) {}

  async execute({
    providerAccountId,
    userId,
    changes,
  }: UpdateProviderAccountCommand): Promise<ProviderAccount> {
    const { key, ...fields } = changes;
    const values: Partial<typeof providerAccounts.$inferInsert> = { ...fields };
    if (changes.warmUp !== undefined)
      await validateWarmUp(
        this.db,
        this.snapshot.current,
        userId,
        [providerAccountId],
        changes.warmUp,
        changes.planChoice,
      );
    if (key !== undefined) {
      await this.requireApiKeyAccount(providerAccountId, userId);
      Object.assign(values, storedKey(this.keyCipher, key));
    }
    if (changes.planChoice !== undefined) {
      await this.requirePlanChoiceOffered(providerAccountId, userId, changes.planChoice);
    }
    if (changes.isEnabled === true) {
      values.disabledReason = null;
    }
    const [updated] = await this.db
      .update(providerAccounts)
      .set(values)
      .where(ownedBy(providerAccounts, providerAccountId, userId))
      .returning(providerAccountColumns);
    if (!updated) {
      throw new NotFoundException('Provider Account not found');
    }
    await this.snapshot.changed();
    if (changes.warmUp?.mode === 'recovery')
      this.background.run(this.commands.execute(new WarmUpCommand(providerAccountId, 'recovery')));
    return updated;
  }

  private async requirePlanChoiceOffered(
    providerAccountId: string,
    userId: string,
    planChoice: string,
  ): Promise<void> {
    const [provider] = await this.db
      .select({
        name: providers.name,
        plans: providers.plans,
        allowsNoPlan: providers.allowsNoPlan,
      })
      .from(providerAccounts)
      .innerJoin(providers, eq(providerAccounts.providerId, providers.id))
      .where(ownedBy(providerAccounts, providerAccountId, userId));
    if (provider) {
      assertPlanChoiceOffered(provider, planChoice);
    }
  }

  private async requireApiKeyAccount(providerAccountId: string, userId: string): Promise<void> {
    const [account] = await this.db
      .select({ credentialKind: providerAccounts.credentialKind })
      .from(providerAccounts)
      .where(ownedBy(providerAccounts, providerAccountId, userId));
    if (account?.credentialKind === 'oauth-login') {
      throw new ConflictException(
        "Provider Account holds an OAuth Login, which a key can't replace",
      );
    }
  }
}
