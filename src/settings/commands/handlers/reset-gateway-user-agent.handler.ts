import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toGatewayUserAgentSetting } from '@/settings/models/gateway-user-agent-view';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';
import { SETTING_DEFINITIONS } from '@/settings/models/setting-definitions';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ResetGatewayUserAgentCommand } from '@/settings/commands/impl/reset-gateway-user-agent.command';

@CommandHandler(ResetGatewayUserAgentCommand)
export class ResetGatewayUserAgentHandler implements ICommandHandler<ResetGatewayUserAgentCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(): Promise<GatewayUserAgentSetting> {
    await this.store.reset('identifyGatewayUpstream');
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toGatewayUserAgentSetting({
      value: SETTING_DEFINITIONS.identifyGatewayUpstream.default,
      isDefault: true,
    });
  }
}
