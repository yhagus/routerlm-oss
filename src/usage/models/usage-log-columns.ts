import { sql } from 'drizzle-orm';
import { attempts, usageLogs } from '@/db/schemas';
import { hasOutputSpeed, outputSpeed } from './output-speed';

const servedProviderName = sql<string | null>`(
  select ${attempts.providerName} from ${attempts}
  where ${attempts.usageLogId} = ${usageLogs.id} and ${usageLogs.providerAccountId} is not null
  order by ${attempts.startedAt} desc, ${attempts.id} desc
  limit 1
)`;

const rowOutputSpeed = sql<
  number | null
>`case when ${hasOutputSpeed} then ${outputSpeed} end`.mapWith((value: string | number | null) =>
  value === null ? null : Number(value),
);

export const usageLogSummaryColumns = {
  id: usageLogs.id,
  createdAt: usageLogs.createdAt,
  modelId: usageLogs.modelId,
  modelName: usageLogs.modelName,
  apiKeyId: usageLogs.apiKeyId,
  apiKeyName: usageLogs.apiKeyName,
  modelAllowanceId: usageLogs.modelAllowanceId,
  modelAllowanceLabel: usageLogs.modelAllowanceLabel,
  integrationId: usageLogs.integrationId,
  integrationName: usageLogs.integrationName,
  customerId: usageLogs.customerId,
  isQuotaWarmUp: usageLogs.isQuotaWarmUp,
  isPlayground: usageLogs.isPlayground,
  userId: usageLogs.userId,
  userEmail: usageLogs.userEmail,
  upstreamModelName: usageLogs.upstreamModelName,
  servedModelName: usageLogs.servedModelName,
  providerSlug: usageLogs.providerSlug,
  providerName: servedProviderName,
  providerAccountName: usageLogs.providerAccountName,
  clientProtocol: usageLogs.clientProtocol,
  upstreamProtocol: usageLogs.upstreamProtocol,
  isStreamed: usageLogs.isStreamed,
  httpStatus: usageLogs.httpStatus,
  errorCode: usageLogs.errorCode,
  errorOrigin: usageLogs.errorOrigin,
  userAgent: usageLogs.userAgent,
  clientIp: usageLogs.clientIp,
  serviceTier: usageLogs.serviceTier,
  pricingWindowName: usageLogs.pricingWindowName,
  inputTokens: usageLogs.inputTokens,
  outputTokens: usageLogs.outputTokens,
  cacheReadTokens: usageLogs.cacheReadTokens,
  cacheWriteTokens: usageLogs.cacheWriteTokens,
  reasoningTokens: usageLogs.reasoningTokens,
  requestBytes: usageLogs.requestBytes,
  responseBytes: usageLogs.responseBytes,
  cost: usageLogs.cost,
  metadata: usageLogs.metadata,
  timeToFirstTokenMs: usageLogs.timeToFirstTokenMs,
  outputSpeed: rowOutputSpeed,
  isReasoningStreamed: usageLogs.isReasoningStreamed,
  finishReason: usageLogs.finishReason,
  maxOutputTokens: usageLogs.maxOutputTokens,
  requestedReasoningEffort: usageLogs.requestedReasoningEffort,
  reasoningEffortReason: usageLogs.reasoningEffortReason,
  reasoningEffort: usageLogs.reasoningEffort,
  thinkingBudgetTokens: usageLogs.thinkingBudgetTokens,
  toolCount: usageLogs.toolCount,
  toolCallCount: usageLogs.toolCallCount,
  imageCount: usageLogs.imageCount,
  durationMs: usageLogs.durationMs,
  slotWaitMs: usageLogs.slotWaitMs,
  attemptCount: usageLogs.attemptCount,
  isCancelled: usageLogs.isCancelled,
  isIncomplete: usageLogs.isIncomplete,
  isServedFromResponseCache: usageLogs.isServedFromResponseCache,
};
