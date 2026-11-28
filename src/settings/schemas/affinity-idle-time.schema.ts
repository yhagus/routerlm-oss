import { z } from 'zod';
import { settingValueSchema } from '@/settings/models/setting-definitions';

export const newAffinityIdleTimeSchema = z.object({
  minutes: settingValueSchema('affinityIdleMinutes'),
});
export type NewAffinityIdleTime = z.infer<typeof newAffinityIdleTimeSchema>;
