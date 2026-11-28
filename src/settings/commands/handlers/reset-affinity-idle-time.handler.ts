import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toAffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time-view';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';
import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ResetAffinityIdleTimeCommand } from '@/settings/commands/impl/reset-affinity-idle-time.command';

@CommandHandler(ResetAffinityIdleTimeCommand)
export class ResetAffinityIdleTimeHandler implements ICommandHandler<ResetAffinityIdleTimeCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(): Promise<AffinityIdleTimeSetting> {
    await this.store.reset('affinityIdleMinutes');
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toAffinityIdleTimeSetting({
      value: SETTING_DEFINITIONS.affinityIdleMinutes.default,
      isDefault: true,
    });
  }
}
