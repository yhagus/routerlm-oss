import type { AffinityIdleTimeSetting } from './affinity-idle-time';
import { SETTING_DEFINITIONS } from './setting-definitions';
import type { SettingValue } from '@/settings/providers/settings-store';

const { default: defaultMinutes, min, max } = SETTING_DEFINITIONS.affinityIdleMinutes;

export function toAffinityIdleTimeSetting({
  value,
  isDefault,
}: SettingValue): AffinityIdleTimeSetting {
  return { minutes: value, defaultMinutes, isDefault, min, max };
}
