import { z } from 'zod';
import { SPEND_LIMIT_MODES } from '@/db/schemas';
import { hasAnyField, nothingToChange } from '@/libs/schemas/partial-update.schema';

export const MAX_NAME_LENGTH = 100;
export const MAX_CUSTOMER_ID_LENGTH = 200;
const MAX_ALLOWED_MODELS = 500;
const MAX_ALLOWED_MODEL_GROUPS = 500;
export const MAX_SPEND_LIMIT_USD = 99_999_999;
const SPEND_LIMIT_DECIMALS = 10;
export const MAX_REQUEST_RATE = 2_147_483_647;
export const MAX_CONCURRENCY_LIMIT = 2_147_483_647;
export const MAX_MODEL_ALLOWANCES = 20;
export const MIN_MODEL_ALLOWANCE_PRIORITY = -2_147_483_648;
export const MAX_MODEL_ALLOWANCE_PRIORITY = 2_147_483_647;

function hasAtMostSpendLimitDecimals(amount: number): boolean {
  return Number(amount.toFixed(SPEND_LIMIT_DECIMALS)) === amount;
}

export const expiresAtSchema = z.iso
  .datetime({ offset: true })
  .pipe(z.coerce.date())
  .refine((expiresAt) => expiresAt.getTime() > Date.now(), {
    error: 'The expiry must be in the future',
  })
  .nullable();

export const allowedModelIdsSchema = z
  .array(z.uuid())
  .max(MAX_ALLOWED_MODELS)
  .transform((ids) => [...new Set(ids)]);

const allowedModelGroupIdsSchema = z
  .array(z.uuid())
  .max(MAX_ALLOWED_MODEL_GROUPS)
  .transform((ids) => [...new Set(ids)]);

export const spendLimitSchema = z
  .number()
  .min(0)
  .max(MAX_SPEND_LIMIT_USD)
  .refine(hasAtMostSpendLimitDecimals, {
    error: `A Spend Limit has at most ${SPEND_LIMIT_DECIMALS} decimal places`,
  })
  .nullable();

export const requestRateSchema = z.number().int().min(1).max(MAX_REQUEST_RATE).nullable();

export const concurrencyLimitSchema = z.number().int().min(1).max(MAX_CONCURRENCY_LIMIT).nullable();

export const modelAllowancePrioritySchema = z
  .number()
  .int()
  .min(MIN_MODEL_ALLOWANCE_PRIORITY)
  .max(MAX_MODEL_ALLOWANCE_PRIORITY)
  .nullable();

export const spendLimitModeSchema = z.enum(SPEND_LIMIT_MODES);

const apiKeyFieldsSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  expiresAt: expiresAtSchema,
  allowedModelIds: allowedModelIdsSchema,
  allowedModelGroupIds: allowedModelGroupIdsSchema,
  directUpstreamAccess: z.boolean(),
  spendLimit: spendLimitSchema,
  spendLimitMode: spendLimitModeSchema,
  requestRate: requestRateSchema,
  concurrencyLimit: concurrencyLimitSchema,
  responseCache: z.boolean(),
});

export const newApiKeySchema = apiKeyFieldsSchema.extend({
  expiresAt: expiresAtSchema.default(null),
  allowedModelIds: allowedModelIdsSchema.default([]),
  allowedModelGroupIds: allowedModelGroupIdsSchema.default([]),
  directUpstreamAccess: z.boolean().default(false),
  spendLimit: spendLimitSchema.default(null),
  spendLimitMode: spendLimitModeSchema.default('cap'),
  requestRate: requestRateSchema.default(null),
  concurrencyLimit: concurrencyLimitSchema.default(null),
  responseCache: z.boolean().default(false),
});
export type NewApiKey = z.infer<typeof newApiKeySchema>;

export const apiKeyChangesSchema = apiKeyFieldsSchema
  .partial()
  .refine(hasAnyField, nothingToChange);
export type ApiKeyChanges = z.infer<typeof apiKeyChangesSchema>;

export const apiKeyListQuerySchema = z.object({
  integrationId: z.uuid().optional(),
  customerId: z.string().trim().min(1).max(MAX_CUSTOMER_ID_LENGTH).optional(),
});
export type ApiKeyListQuery = z.infer<typeof apiKeyListQuerySchema>;
