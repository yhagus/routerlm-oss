import { Command } from '@nestjs/cqrs';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';

export class ResetGatewayUserAgentCommand extends Command<GatewayUserAgentSetting> {}
