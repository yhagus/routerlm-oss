import { z } from 'zod';
import { GATEWAY_VERSION } from '@/libs/models/gateway-version';

export const seenVersionSchema = z.object({ version: z.literal(GATEWAY_VERSION) });
export type SeenVersion = z.infer<typeof seenVersionSchema>;
