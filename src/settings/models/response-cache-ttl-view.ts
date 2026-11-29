import type { ResponseCacheTtlSetting } from './response-cache-ttl';
import { SETTING_DEFINITIONS } from './setting-definitions';
import type { SettingValue } from '@/settings/providers/settings-store';

const { default: defaultSeconds, min, max } = SETTING_DEFINITIONS.responseCacheTtlSeconds;

export function toResponseCacheTtlSetting({
  value,
  isDefault,
}: SettingValue): ResponseCacheTtlSetting {
  return { seconds: value, defaultSeconds, isDefault, min, max };
}
