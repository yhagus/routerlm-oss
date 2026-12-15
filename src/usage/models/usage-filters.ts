import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import {
  and,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import { type ErrorOrigin, usageLogs } from '@/db/schemas';
import type { UsageFilter, UsageStatus } from '@/usage/schemas/usage.schema';
import { selectedRecords } from '@/libs/models/workspace-selection';

const FIRST_ERROR_STATUS = 400;

export function whereFilter(scope: WorkspaceSelection, filter: UsageFilter): SQL | undefined {
  return and(
    selectedRecords(scope),
    filter.from === undefined ? undefined : gte(usageLogs.createdAt, filter.from),
    filter.to === undefined ? undefined : lt(usageLogs.createdAt, filter.to),
    filter.modelId === undefined ? undefined : inArray(usageLogs.modelId, filter.modelId),
    filter.modelAllowanceId === undefined
      ? undefined
      : inArray(usageLogs.modelAllowanceId, filter.modelAllowanceId),
    callerCondition(filter),
    customerCondition(filter),
    not(statusCondition('failed')),
    filter.serviceTier === undefined
      ? undefined
      : inArray(usageLogs.serviceTier, filter.serviceTier),
    filter.servedModelName === undefined
      ? undefined
      : eq(usageLogs.servedModelName, filter.servedModelName),
    filter.isServedFromResponseCache === undefined
      ? undefined
      : eq(usageLogs.isServedFromResponseCache, filter.isServedFromResponseCache),
    filter.q === undefined ? undefined : searchCondition(filter.q),
  );
}

function searchCondition(text: string): SQL | undefined {
  const isUsageLogId = z.uuid().safeParse(text).success;
  const pattern = containing(text);
  return or(
    namesOrErrorCodeContain(text),
    ilike(usageLogs.userAgent, pattern),
    ilike(usageLogs.clientIp, pattern),
    isUsageLogId ? eq(usageLogs.id, text) : undefined,
  );
}

export function namesOrErrorCodeContain(text: string): SQL | undefined {
  const pattern = containing(text);
  return or(
    ilike(usageLogs.modelName, pattern),
    ilike(usageLogs.apiKeyName, pattern),
    ilike(usageLogs.errorCode, pattern),
  );
}

export function containing(text: string): string {
  return `%${escapeLikeWildcards(text)}%`;
}

export function startingWith(text: string): string {
  return `${escapeLikeWildcards(text)}%`;
}

function escapeLikeWildcards(text: string): string {
  return text.replace(/[\\%_]/g, (wildcard) => `\\${wildcard}`);
}

export function callerCondition({
  apiKeyId,
  isPlayground,
  isQuotaWarmUp,
}: Pick<UsageFilter, 'apiKeyId' | 'isPlayground' | 'isQuotaWarmUp'>): SQL | undefined {
  const selected = or(
    apiKeyId === undefined ? undefined : inArray(usageLogs.apiKeyId, apiKeyId),
    isPlayground ? eq(usageLogs.isPlayground, true) : undefined,
    isQuotaWarmUp ? eq(usageLogs.isQuotaWarmUp, true) : undefined,
  );
  return and(
    selected,
    isPlayground === false ? eq(usageLogs.isPlayground, false) : undefined,
    isQuotaWarmUp === false ? eq(usageLogs.isQuotaWarmUp, false) : undefined,
  );
}

export function customerCondition({
  integrationId,
  customerId,
}: Pick<UsageFilter, 'integrationId' | 'customerId'>): SQL | undefined {
  return and(
    integrationId === undefined ? undefined : inArray(usageLogs.integrationId, integrationId),
    customerId === undefined ? undefined : eq(usageLogs.customerId, customerId),
  );
}

export function failedWithOriginCondition(origin: ErrorOrigin): SQL | undefined {
  return and(statusCondition('failed'), eq(usageLogs.errorOrigin, origin));
}

export function statusCondition(status: UsageStatus): SQL | undefined {
  switch (status) {
    case 'cancelled':
      return eq(usageLogs.isCancelled, true);
    case 'failed':
      return and(
        eq(usageLogs.isCancelled, false),
        or(isNotNull(usageLogs.errorCode), gte(usageLogs.httpStatus, FIRST_ERROR_STATUS)),
      );
    case 'succeeded':
      return and(
        eq(usageLogs.isCancelled, false),
        isNull(usageLogs.errorCode),
        lt(usageLogs.httpStatus, FIRST_ERROR_STATUS),
      );
  }
}
