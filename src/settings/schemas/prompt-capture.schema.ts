import { z } from 'zod';
import { settingValueSchema } from '@/settings/models/setting-definitions';

export const newPromptCaptureSchema = z.object({
  capture: settingValueSchema('captureRequestPrompts'),
});
export type NewPromptCapture = z.infer<typeof newPromptCaptureSchema>;
