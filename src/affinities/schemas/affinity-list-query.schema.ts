import { z } from 'zod';
import { AFFINITY_STATES } from '@/inference/schemas/affinity.schema';

export const affinityListQuerySchema = z.object({
  apiKeyId: z.uuid().optional(),
  providerId: z.uuid().optional(),
  providerAccountId: z.uuid().optional(),
  state: z.enum(AFFINITY_STATES).optional(),
});
export type AffinityListQuery = z.infer<typeof affinityListQuerySchema>;
