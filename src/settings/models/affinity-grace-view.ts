import type { AffinityGraceSetting } from './affinity-grace';
import { SETTING_DEFINITIONS } from './setting-definitions';
import type { SettingValue } from '@/settings/providers/settings-store';

const { default: defaultSeconds, min, max } = SETTING_DEFINITIONS.affinityGraceSeconds;

export function toAffinityGraceSetting({ value, isDefault }: SettingValue): AffinityGraceSetting {
  return { seconds: value, defaultSeconds, isDefault, min, max };
}
