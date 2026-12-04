import { z } from 'zod';
import { searchTextSchema } from '@/usage/schemas/usage.schema';

const MAX_PAGE_SIZE = 200;
const DEFAULT_PAGE_SIZE = 50;

export const catalogGapPageQuerySchema = z.object({
  q: searchTextSchema.optional(),
  held: z.stringbool().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type CatalogGapPageQuery = z.infer<typeof catalogGapPageQuerySchema>;
