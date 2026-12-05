import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toConcurrencyWaitSetting } from '@/settings/models/concurrency-wait-view';
import type { ConcurrencyWaitSetting } from '@/settings/models/concurrency-wait';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangeConcurrencyWaitCommand } from '@/settings/commands/impl/change-concurrency-wait.command';

@CommandHandler(ChangeConcurrencyWaitCommand)
export class ChangeConcurrencyWaitHandler implements ICommandHandler<ChangeConcurrencyWaitCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ seconds }: ChangeConcurrencyWaitCommand): Promise<ConcurrencyWaitSetting> {
    await this.store.write('concurrencyWaitSeconds', seconds);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toConcurrencyWaitSetting({ value: seconds, isDefault: false });
  }
}
