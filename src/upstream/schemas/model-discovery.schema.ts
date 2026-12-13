import { z } from 'zod';
import { CAPABILITIES, MODEL_KINDS, UPSTREAM_PROTOCOLS } from '@/db/schemas';

const target = z.strictObject({ providerId: z.uuid(), protocol: z.enum(UPSTREAM_PROTOCOLS) });
export const discoverySchema = target.extend({ accountId: z.uuid().optional() });
export type Discovery = z.infer<typeof discoverySchema>;

const limit = z.int32().positive().optional();
const price = z.number().nonnegative().max(999999.999999).optional();
const text = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0 && !value.includes('\0'));
export const candidateSchema = z.object({
  id: text.max(512),
  name: text.optional(),
  kind: z.enum(MODEL_KINDS).optional(),
  capabilities: z.array(z.enum(CAPABILITIES)).optional(),
  contextSize: limit,
  maxOutputTokens: limit,
  inputPrice: price,
  outputPrice: price,
  cacheReadPrice: price,
  cacheWritePrice: price,
});
export type Candidate = z.infer<typeof candidateSchema>;
export const bulkSchema = target.extend({
  revision: z.string().length(64),
  models: z
    .array(candidateSchema.strict())
    .min(1)
    .refine(
      (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
      'Select each model only once',
    ),
});
export type BulkSelection = z.infer<typeof bulkSchema>;
