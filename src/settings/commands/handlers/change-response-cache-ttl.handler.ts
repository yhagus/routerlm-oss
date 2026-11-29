import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl-view';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangeResponseCacheTtlCommand } from '@/settings/commands/impl/change-response-cache-ttl.command';

@CommandHandler(ChangeResponseCacheTtlCommand)
export class ChangeResponseCacheTtlHandler implements ICommandHandler<ChangeResponseCacheTtlCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({ seconds }: ChangeResponseCacheTtlCommand): Promise<ResponseCacheTtlSetting> {
    await this.store.write('responseCacheTtlSeconds', seconds);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toResponseCacheTtlSetting({ value: seconds, isDefault: false });
  }
}
