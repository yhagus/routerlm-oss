import { z } from 'zod';
import {
  CLIENT_PROTOCOLS,
  ERROR_ORIGINS,
  FINISH_REASONS,
  GATEWAY_ERROR_CODES,
  RECORDED_ATTEMPT_FAILURES,
  SPEND_LIMIT_MODES,
  UPSTREAM_PROTOCOLS,
} from '@/db/schemas';
import {
  EFFORT_REASONS,
  REASONING_EFFORTS,
  SERVICE_TIERS,
} from '@/inference/models/internal-format';
import type { UsageJob } from '@/usage/models/usage-job';

const nullableNumberSchema = z.number().nullable();
const pricesByTierSchema = z.record(z.string(), z.number()).nullable();

const servingTargetSchema = z.object({
  routeId: z.string().nullable(),
  upstreamModelId: z.string(),
  upstreamModelName: z.string(),
  providerSlug: z.string(),
  providerName: z.string(),
  providerAccountId: z.string(),
  providerAccountName: z.string(),
});

const servedBySchema = servingTargetSchema.extend({
  servedModelName: z.string().nullable(),
  upstreamProtocol: z.enum(UPSTREAM_PROTOCOLS),
  serviceTier: z.enum(SERVICE_TIERS).nullable(),
  prices: z.object({
    inputPrice: nullableNumberSchema,
    outputPrice: nullableNumberSchema,
    cacheReadPrice: nullableNumberSchema,
    cacheWritePrice: nullableNumberSchema,
  }),
  pricingWindowName: z.string().nullable(),
  unitPrices: z.object({
    pricePerImage: nullableNumberSchema,
    pricePerImageBySize: pricesByTierSchema,
    pricePerInputImage: nullableNumberSchema,
    pricePerSecondByResolution: pricesByTierSchema,
    pricePerMillionCharacters: nullableNumberSchema,
    pricePerAudioSecond: nullableNumberSchema,
  }),
});

const attemptRecordSchema = servingTargetSchema.extend({
  startedAt: z.string(),
  upstreamProtocol: z.enum(UPSTREAM_PROTOCOLS).nullable(),
  upstreamStatus: nullableNumberSchema,
  failureReason: z.enum(RECORDED_ATTEMPT_FAILURES).nullable(),
  durationMs: z.number(),
  upstreamRequestId: z.string().nullable(),
});

const capturedMessageSchema = z.object({
  headers: z.record(z.string(), z.string()),
  body: z.string(),
});

const errorCaptureSchema = z.object({
  requestCaptureId: z.string(),
  request: capturedMessageSchema,
  failedAttempts: z.array(
    z.object({
      captureId: z.string(),
      attemptIndex: z.number(),
      upstreamResponse: capturedMessageSchema.nullable(),
    }),
  ),
});

const callerSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('api-key'),
    apiKeyId: z.string(),
    apiKeyName: z.string(),
    spendLimitMode: z.enum(SPEND_LIMIT_MODES).default('cap'),
    customer: z
      .object({ integrationId: z.string(), integrationName: z.string(), customerId: z.string() })
      .nullable(),
    modelAllowance: z
      .object({ id: z.uuid(), label: z.string().nullable() })
      .nullable()
      .default(null),
  }),
  z.object({ kind: z.literal('quota-warm-up'), userId: z.uuid() }),
  z.object({ kind: z.literal('playground'), userId: z.string(), userEmail: z.string() }),
  z.object({ kind: z.literal('unidentified') }),
]);

export const usageJobSchema = z.object({
  usageLogId: z.uuid(),
  receivedAt: z.string(),
  caller: callerSchema,
  modelId: z.string().nullable(),
  modelName: z.string().nullable(),
  requestedModelName: z.string().nullable(),
  clientProtocol: z.enum(CLIENT_PROTOCOLS),
  isStreamed: z.boolean(),
  httpStatus: z.number(),
  errorCode: z.enum(GATEWAY_ERROR_CODES).nullable(),
  errorOrigin: z.enum(ERROR_ORIGINS).nullable(),
  userAgent: z.string().nullable(),
  clientIp: z.string().nullable(),
  servedBy: servedBySchema.nullable(),
  usage: z
    .object({
      inputTokens: nullableNumberSchema,
      outputTokens: nullableNumberSchema,
      cacheReadTokens: nullableNumberSchema,
      cacheWriteTokens: nullableNumberSchema,
      reasoningTokens: nullableNumberSchema,
      creditCost: nullableNumberSchema,
    })
    .nullable(),
  units: z
    .object({
      imagesOut: z.number().optional(),
      imagesIn: z.number().optional(),
      outputSeconds: z.number().optional(),
      audioSeconds: z.number().optional(),
      characters: z.number().optional(),
      tier: z.string().optional(),
    })
    .nullable(),
  requestBytes: z.number(),
  responseBytes: z.number(),
  timeToFirstTokenMs: nullableNumberSchema,
  isReasoningStreamed: z.boolean(),
  finishReason: z.enum(FINISH_REASONS).nullable(),
  sentParameters: z
    .object({
      maxOutputTokens: nullableNumberSchema,
      requestedReasoningEffort: z.enum(REASONING_EFFORTS).nullish(),
      reasoningEffortReason: z.enum(EFFORT_REASONS).nullish(),
      reasoningEffort: z.enum([...REASONING_EFFORTS, 'none', 'minimal']).nullable(),
      thinkingBudgetTokens: nullableNumberSchema,
    })
    .nullable(),
  toolCount: z.number(),
  toolCallCount: z.number(),
  durationMs: z.number(),
  slotWaitMs: z.number(),
  isCancelled: z.boolean(),
  isServedFromResponseCache: z.boolean(),
  attempts: z.array(attemptRecordSchema),
  errorCapture: errorCaptureSchema.nullable(),
}) satisfies z.ZodType<UsageJob>;
