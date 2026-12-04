import type { SettingValue } from '@/settings/providers/settings-store';
import type { PromptCaptureSetting } from './prompt-capture';
import { SETTING_DEFINITIONS } from './setting-definitions';

const { default: defaultCapture } = SETTING_DEFINITIONS.captureRequestPrompts;

export function toPromptCaptureSetting({
  value,
  isDefault,
}: SettingValue<boolean>): PromptCaptureSetting {
  return { capture: value, defaultCapture, isDefault };
}
