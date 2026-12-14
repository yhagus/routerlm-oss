import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { toGatewayUserAgentSetting } from '@/settings/models/gateway-user-agent-view';
import type { GatewayUserAgentSetting } from '@/settings/models/gateway-user-agent';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ShowGatewayUserAgentQuery } from '@/settings/queries/impl/show-gateway-user-agent.query';

@QueryHandler(ShowGatewayUserAgentQuery)
export class ShowGatewayUserAgentHandler implements IQueryHandler<ShowGatewayUserAgentQuery> {
  constructor(private readonly store: SettingsStore) {}

  async execute(): Promise<GatewayUserAgentSetting> {
    return toGatewayUserAgentSetting(await this.store.read('identifyGatewayUpstream'));
  }
}
