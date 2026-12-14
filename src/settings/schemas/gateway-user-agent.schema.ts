import { z } from 'zod';
import { settingValueSchema } from '@/settings/models/setting-definitions';

export const newGatewayUserAgentSchema = z.object({
  identifiesGateway: settingValueSchema('identifyGatewayUpstream'),
});
export type NewGatewayUserAgent = z.infer<typeof newGatewayUserAgentSchema>;
