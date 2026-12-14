import { Query } from '@nestjs/cqrs';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';

export class ShowGatewayUserAgentQuery extends Query<GatewayUserAgentSetting> {}
