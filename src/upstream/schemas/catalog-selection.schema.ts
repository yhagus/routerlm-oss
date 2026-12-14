import { z } from 'zod';

export const catalogSelectionSchema = z.strictObject({
  slugs: z.array(z.string().min(1)).min(1),
});
export type CatalogSelection = z.infer<typeof catalogSelectionSchema>;
