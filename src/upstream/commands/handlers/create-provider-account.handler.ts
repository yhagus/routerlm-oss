import { ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { FOREIGN_KEY_VIOLATION, hasPostgresErrorCode } from '@/libs/models/postgres-errors';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { ProviderAccountCreatedEvent } from '@/upstream/events/impl/provider-account-created.event';
import { unusedConstellationName } from '@/upstream/models/constellation-name';
import { assertPlanChoiceOffered } from '@/upstream/models/plan-choice';
import { providerVisibleTo } from '@/upstream/models/workspace-scope';
import {
  type ProviderAccount,
  providerAccountColumns,
  storedKey,
} from '@/upstream/models/provider-account';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import { CreateProviderAccountCommand } from '@/upstream/commands/impl/create-provider-account.command';

@CommandHandler(CreateProviderAccountCommand)
export class CreateProviderAccountHandler implements ICommandHandler<CreateProviderAccountCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly snapshot: SnapshotService,
    private readonly eventBus: EventBus,
  ) {}

  async execute({ newAccount, userId }: CreateProviderAccountCommand): Promise<ProviderAccount> {
    const { key, name, ...fields } = newAccount;
    await this.requireProviderAccepts(fields.providerId, userId, fields.planChoice);
    try {
      const [created] = await this.db
        .insert(providerAccounts)
        .values({
          ...fields,
          userId,
          name: name ?? (await this.generateName(fields.providerId, userId)),
          ...storedKey(this.keyCipher, key),
        })
        .returning(providerAccountColumns);
      await this.snapshot.changed();
      this.eventBus.publish(new ProviderAccountCreatedEvent(created.id, created.providerId));
      return created;
    } catch (error) {
      if (hasPostgresErrorCode(error, FOREIGN_KEY_VIOLATION)) {
        throw new NotFoundException('Provider not found');
      }
      throw error;
    }
  }

  private async requireProviderAccepts(
    providerId: string,
    userId: string,
    planChoice: string | undefined,
  ): Promise<void> {
    const [provider] = await this.db
      .select({
        name: providers.name,
        credentialKinds: providers.credentialKinds,
        plans: providers.plans,
        allowsNoPlan: providers.allowsNoPlan,
      })
      .from(providers)
      .where(and(eq(providers.id, providerId), providerVisibleTo(userId)));
    if (!provider) {
      throw new NotFoundException('Provider not found');
    }
    if (!provider.credentialKinds.includes('api-key')) {
      throw new ConflictException(
        `${provider.name} accepts only OAuth Login; sign in instead of adding an API key`,
      );
    }
    if (planChoice !== undefined) {
      assertPlanChoiceOffered(provider, planChoice);
    }
  }

  private async generateName(providerId: string, userId: string): Promise<string> {
    const siblings = await this.db
      .select({ name: providerAccounts.name })
      .from(providerAccounts)
      .where(and(eq(providerAccounts.providerId, providerId), eq(providerAccounts.userId, userId)));
    return unusedConstellationName(new Set(siblings.map((sibling) => sibling.name)));
  }
}
