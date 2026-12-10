import { z } from 'zod';
import { hasAnyField, nothingToChange } from '@/libs/schemas/partial-update.schema';
import {
  MAX_MODEL_ALLOWANCES,
  MAX_NAME_LENGTH,
  concurrencyLimitSchema,
  modelAllowancePrioritySchema,
  newApiKeySchema,
  requestRateSchema,
  spendLimitSchema,
} from './api-key.schema';
import { NO_ALLOWANCE_TARGETS_MESSAGE } from '@/api-keys/models/model-allowances';

const labelSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH).nullable();

const targetIdsSchema = z.array(z.uuid()).transform((ids) => [...new Set(ids)]);

const hasTargets = (allowance: { modelIds: string[]; modelGroupIds: string[] }): boolean =>
  allowance.modelIds.length > 0 || allowance.modelGroupIds.length > 0;
const noTargets = { message: NO_ALLOWANCE_TARGETS_MESSAGE, path: ['modelIds'] };

const newModelAllowanceFieldsSchema = z.object({
  label: labelSchema.optional().default(null),
  modelIds: targetIdsSchema.default([]),
  modelGroupIds: targetIdsSchema.default([]),
  spendLimit: spendLimitSchema.optional().default(null),
  requestRate: requestRateSchema.optional().default(null),
  concurrencyLimit: concurrencyLimitSchema.optional().default(null),
  priority: modelAllowancePrioritySchema.optional().default(null),
});

export const newModelAllowanceSchema = newModelAllowanceFieldsSchema.refine(hasTargets, noTargets);
export type NewModelAllowance = z.infer<typeof newModelAllowanceSchema>;

const addToAllowedModelsSchema = z.boolean().default(false);

export const modelAllowanceCreationSchema = newModelAllowanceFieldsSchema
  .extend({ addToAllowedModels: addToAllowedModelsSchema })
  .refine(hasTargets, noTargets)
  .transform(({ addToAllowedModels, ...allowance }) => ({ allowance, addToAllowedModels }));
export type ModelAllowanceCreation = z.infer<typeof modelAllowanceCreationSchema>;

const modelAllowanceChangesSchema = z.object({
  label: labelSchema.optional(),
  modelIds: targetIdsSchema.optional(),
  modelGroupIds: targetIdsSchema.optional(),
  spendLimit: spendLimitSchema.optional(),
  requestRate: requestRateSchema.optional(),
  concurrencyLimit: concurrencyLimitSchema.optional(),
  priority: modelAllowancePrioritySchema.optional(),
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
