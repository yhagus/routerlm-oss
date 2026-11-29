import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toAffinityGraceSetting } from '@/settings/models/affinity-grace-view';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';
import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ResetAffinityGraceCommand } from '@/settings/commands/impl/reset-affinity-grace.command';

@CommandHandler(ResetAffinityGraceCommand)
export class ResetAffinityGraceHandler implements ICommandHandler<ResetAffinityGraceCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(): Promise<AffinityGraceSetting> {
    await this.store.reset('affinityGraceSeconds');
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toAffinityGraceSetting({
      value: SETTING_DEFINITIONS.affinityGraceSeconds.default,
      isDefault: true,
    });
  }
}
