import { z } from 'zod';
import {
  allowedModelIdsSchema,
  concurrencyLimitSchema,
  expiresAtSchema,
  MAX_CUSTOMER_ID_LENGTH,
  MAX_MODEL_ALLOWANCES,
  MAX_NAME_LENGTH,
  requestRateSchema,
  spendLimitModeSchema,
  spendLimitSchema,
} from '@/api-keys/schemas/api-key.schema';
import { newModelAllowanceSchema } from '@/api-keys/schemas/model-allowance.schema';
import { hasAnyField, nothingToChange } from '@/libs/schemas/partial-update.schema';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

const customerIdSchema = z.string().trim().min(1).max(MAX_CUSTOMER_ID_LENGTH);
const nameSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH);

export const newCustomerApiKeySchema = z.object({
  customerId: customerIdSchema,
  name: nameSchema.optional(),
  expiresAt: expiresAtSchema.default(null),
  allowedModelIds: allowedModelIdsSchema.default([]),
  directUpstreamAccess: z.boolean().default(false),
  spendLimit: spendLimitSchema.default(null),
  spendLimitMode: spendLimitModeSchema.default('cap'),
  requestRate: requestRateSchema.default(null),
  concurrencyLimit: concurrencyLimitSchema.default(null),
  modelAllowances: z.array(newModelAllowanceSchema).max(MAX_MODEL_ALLOWANCES).default([]),
});
export type NewCustomerApiKey = z.infer<typeof newCustomerApiKeySchema>;

export const customerApiKeyChangesSchema = z
  .strictObject({
    name: nameSchema,
    expiresAt: expiresAtSchema,
    allowedModelIds: allowedModelIdsSchema,
    directUpstreamAccess: z.boolean(),
    spendLimit: spendLimitSchema,
    spendLimitMode: spendLimitModeSchema,
    requestRate: requestRateSchema,
    concurrencyLimit: concurrencyLimitSchema,
  })
  .partial()
  .refine(hasAnyField, nothingToChange);
export type CustomerApiKeyChanges = z.infer<typeof customerApiKeyChangesSchema>;

export const customerApiKeyPageQuerySchema = z.object({
  customerId: customerIdSchema.optional(),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  pageToken: z.string().min(1).optional(),
});
export type CustomerApiKeyPageQuery = z.infer<typeof customerApiKeyPageQuerySchema>;
