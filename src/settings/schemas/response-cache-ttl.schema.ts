import { z } from 'zod';
import { settingValueSchema } from '@/settings/models/setting-definitions';

export const newResponseCacheTtlSchema = z.object({
  seconds: settingValueSchema('responseCacheTtlSeconds'),
});
export type NewResponseCacheTtl = z.infer<typeof newResponseCacheTtlSchema>;
