import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl-view';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';
import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ResetResponseCacheTtlCommand } from '@/settings/commands/impl/reset-response-cache-ttl.command';

@CommandHandler(ResetResponseCacheTtlCommand)
export class ResetResponseCacheTtlHandler implements ICommandHandler<ResetResponseCacheTtlCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(): Promise<ResponseCacheTtlSetting> {
    await this.store.reset('responseCacheTtlSeconds');
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toResponseCacheTtlSetting({
      value: SETTING_DEFINITIONS.responseCacheTtlSeconds.default,
      isDefault: true,
    });
  }
}
