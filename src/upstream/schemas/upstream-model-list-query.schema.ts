import { z } from 'zod';
import { MODEL_KINDS } from '@/db/schemas';

const MAX_LIMIT = 500;
const MAX_QUERY_LENGTH = 200;

export const upstreamModelListQuerySchema = z.object({
  providerId: z.uuid().optional(),
  kind: z.enum(MODEL_KINDS).optional(),
  q: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
});
export type UpstreamModelListQuery = z.infer<typeof upstreamModelListQuerySchema>;
