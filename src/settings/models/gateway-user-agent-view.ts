import type { SettingValue } from '@/settings/providers/settings-store';
import { SETTING_DEFINITIONS } from './setting-definitions';
import type { GatewayUserAgentSetting } from './gateway-user-agent';

const { default: defaultIdentifiesGateway } = SETTING_DEFINITIONS.identifyGatewayUpstream;

export function toGatewayUserAgentSetting({
  value,
  isDefault,
}: SettingValue<boolean>): GatewayUserAgentSetting {
  return { identifiesGateway: value, defaultIdentifiesGateway, isDefault };
}
