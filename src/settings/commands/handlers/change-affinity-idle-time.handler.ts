import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toAffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time-view';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangeAffinityIdleTimeCommand } from '@/settings/commands/impl/change-affinity-idle-time.command';

@CommandHandler(ChangeAffinityIdleTimeCommand)
export class ChangeAffinityIdleTimeHandler implements ICommandHandler<ChangeAffinityIdleTimeCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ minutes }: ChangeAffinityIdleTimeCommand): Promise<AffinityIdleTimeSetting> {
    await this.store.write('affinityIdleMinutes', minutes);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toAffinityIdleTimeSetting({ value: minutes, isDefault: false });
  }
}
