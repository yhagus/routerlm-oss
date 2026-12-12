import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { DeleteProviderAccountCommand } from '@/upstream/commands/impl/delete-provider-account.command';
import { ownedBy } from '@/libs/models/workspace-ownership';

@CommandHandler(DeleteProviderAccountCommand)
export class DeleteProviderAccountHandler implements ICommandHandler<DeleteProviderAccountCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ providerAccountId, userId }: DeleteProviderAccountCommand): Promise<void> {
    const deleted = await this.db
      .delete(providerAccounts)
      .where(ownedBy(providerAccounts, providerAccountId, userId))
      .returning({ id: providerAccounts.id });
    if (deleted.length === 0) {
      throw new NotFoundException('Provider Account not found');
    }
    await this.snapshot.changed();
  }
}
