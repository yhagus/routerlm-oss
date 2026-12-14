import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ReloadSnapshotCommand } from '@/snapshot/commands/impl/reload-snapshot.command';
import { toGatewayUserAgentSetting } from '@/settings/models/gateway-user-agent-view';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ChangeGatewayUserAgentCommand } from '@/settings/commands/impl/change-gateway-user-agent.command';

@CommandHandler(ChangeGatewayUserAgentCommand)
export class ChangeGatewayUserAgentHandler implements ICommandHandler<ChangeGatewayUserAgentCommand> {
  constructor(
    private readonly store: SettingsStore,
    private readonly commandBus: CommandBus,
  ) {}

  async execute({
    identifiesGateway,
  }: ChangeGatewayUserAgentCommand): Promise<GatewayUserAgentSetting> {
    await this.store.write('identifyGatewayUpstream', identifiesGateway);
    await this.commandBus.execute(new ReloadSnapshotCommand());
    return toGatewayUserAgentSetting({ value: identifiesGateway, isDefault: false });
  }
}
