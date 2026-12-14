import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import { providerAccounts } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { BackgroundWork } from '@/libs/providers/background-work';
import {
  ConfigureWarmUpCommand,
  WarmUpCommand,
} from '@/quota-meters/commands/impl/warm-up.command';
import { validateWarmUp } from '@/quota-meters/models/warm-up';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';

@CommandHandler(ConfigureWarmUpCommand)
export class ConfigureWarmUpHandler implements ICommandHandler<ConfigureWarmUpCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly snapshot: SnapshotService,
    private readonly commands: CommandBus,
    private readonly background: BackgroundWork,
  ) {}
  async execute({
    ownerId,
    config: { accountIds, warmUp },
  }: ConfigureWarmUpCommand): Promise<void> {
    await validateWarmUp(this.db, this.snapshot.current, ownerId, accountIds, warmUp);
    await this.db
      .update(providerAccounts)
      .set({ warmUp })
      .where(and(eq(providerAccounts.userId, ownerId), inArray(providerAccounts.id, accountIds)));
    await this.snapshot.changed();
    if (warmUp?.mode === 'recovery') {
      for (const id of accountIds)
        this.background.run(this.commands.execute(new WarmUpCommand(id, 'recovery')));
    }
  }
}
