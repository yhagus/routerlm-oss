import { z } from 'zod';
import { hasAnyField, nothingToChange } from '@/libs/schemas/partial-update.schema';
import {
  MAX_MODEL_ALLOWANCES,
  MAX_NAME_LENGTH,
  concurrencyLimitSchema,
  newApiKeySchema,
  requestRateSchema,
  spendLimitSchema,
} from './api-key.schema';

const labelSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH).nullable();

export const modelIdsSchema = z
  .array(z.uuid())
  .min(1)
  .transform((ids) => [...new Set(ids)]);

export const newModelAllowanceSchema = z.object({
  label: labelSchema.optional().default(null),
  modelIds: modelIdsSchema,
  spendLimit: spendLimitSchema.optional().default(null),
  requestRate: requestRateSchema.optional().default(null),
  concurrencyLimit: concurrencyLimitSchema.optional().default(null),
});
export type NewModelAllowance = z.infer<typeof newModelAllowanceSchema>;

const addToAllowedModelsSchema = z.boolean().default(false);

export const modelAllowanceCreationSchema = newModelAllowanceSchema
  .extend({ addToAllowedModels: addToAllowedModelsSchema })
  .transform(({ addToAllowedModels, ...allowance }) => ({ allowance, addToAllowedModels }));
export type ModelAllowanceCreation = z.infer<typeof modelAllowanceCreationSchema>;

const modelAllowanceChangesSchema = z.object({
  label: labelSchema.optional(),
  modelIds: modelIdsSchema.optional(),
  spendLimit: spendLimitSchema.optional(),
  requestRate: requestRateSchema.optional(),
  concurrencyLimit: concurrencyLimitSchema.optional(),
});
export type ModelAllowanceChanges = z.infer<typeof modelAllowanceChangesSchema>;

export const modelAllowanceUpdateSchema = modelAllowanceChangesSchema
  .extend({ addToAllowedModels: addToAllowedModelsSchema })
  .transform(({ addToAllowedModels, ...changes }) => ({ changes, addToAllowedModels }))
  .refine(({ changes }) => hasAnyField(changes), nothingToChange);
export type ModelAllowanceUpdate = z.infer<typeof modelAllowanceUpdateSchema>;

export const newApiKeyWithModelAllowancesSchema = newApiKeySchema.extend({
  modelAllowances: z.array(newModelAllowanceSchema).max(MAX_MODEL_ALLOWANCES).default([]),
});
export type NewApiKeyWithModelAllowances = z.infer<typeof newApiKeyWithModelAllowancesSchema>;
