import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toAffinityGraceSetting } from '@/settings/models/affinity-grace-view';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangeAffinityGraceCommand } from '@/settings/commands/impl/change-affinity-grace.command';

@CommandHandler(ChangeAffinityGraceCommand)
export class ChangeAffinityGraceHandler implements ICommandHandler<ChangeAffinityGraceCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ seconds }: ChangeAffinityGraceCommand): Promise<AffinityGraceSetting> {
    await this.store.write('affinityGraceSeconds', seconds);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toAffinityGraceSetting({ value: seconds, isDefault: false });
  }
}
