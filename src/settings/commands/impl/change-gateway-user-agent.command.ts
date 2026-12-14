import { Command } from '@nestjs/cqrs';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';

export class ChangeGatewayUserAgentCommand extends Command<GatewayUserAgentSetting> {
  constructor(readonly identifiesGateway: boolean) {
    super();
  }
}
