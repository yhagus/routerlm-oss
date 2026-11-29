import { z } from 'zod';
import { settingValueSchema } from '@/settings/models/setting-definitions';

export const newAffinityGraceSchema = z.object({
  seconds: settingValueSchema('affinityGraceSeconds'),
});
export type NewAffinityGrace = z.infer<typeof newAffinityGraceSchema>;
