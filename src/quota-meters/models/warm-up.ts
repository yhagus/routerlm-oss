import { BadRequestException, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { providerAccounts, providers, type QuotaReaderName } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { minuteOfDayOf, wallClockAt } from '@/pricing-windows/models/wall-clock';
import type { WarmUp, WarmUpState } from '@/quota-meters/schemas/warm-up.schema';
import { isVisibleTo, type Snapshot } from '@/snapshot/models/snapshot';
import { planOf } from '@/upstream/models/plan-choice';
import type { ProviderAccountQuota } from './quota-meter';

export const MINUTE_MS = 60_000;
const FIVE_HOURS_MS = 300 * MINUTE_MS;
export const MAX_SENDS = 3;
export const WEEKLY_ONLY_MODEL = 'MiniMax-M4';

export function supportsWarmUp(reader: QuotaReaderName | null): boolean {
  return reader === 'openai-codex' || reader === 'kimi-code' || reader === 'minimax-m-plan';
}

export function warmUpModel(
  snapshot: Snapshot,
  account: {
    providerId: string;
    userId: string;
    plan: string | null;
    reader: QuotaReaderName | null;
  },
  id: string,
) {
  const model = snapshot.upstreamModelsById.get(id);
  if (
    !model ||
    !isVisibleTo(model, account.userId) ||
    model.provider.id !== account.providerId ||
    !model.isEnabled ||
    model.kind !== 'chat'
  )
    return null;
  if (account.reader === 'minimax-m-plan' && model.upstreamModelId === WEEKLY_ONLY_MODEL)
    return null;
  if (model.planCoverage !== null && (!account.plan || !model.planCoverage.includes(account.plan)))
    return null;
  return model;
}

export async function validateWarmUp(
  db: Database,
  snapshot: Snapshot,
  ownerId: string,
  ids: string[],
  config: WarmUp | null,
  planChoice?: string,
) {
  const rows = await db
    .select({
      providerId: providerAccounts.providerId,
      userId: providerAccounts.userId,
      plan: providerAccounts.plan,
      planChoice: providerAccounts.planChoice,
      reader: providers.quotaReader,
    })
    .from(providerAccounts)
    .innerJoin(providers, eq(providers.id, providerAccounts.providerId))
    .where(and(eq(providerAccounts.userId, ownerId), inArray(providerAccounts.id, ids)));
  if (rows.length !== ids.length) throw new NotFoundException('Provider Account not found');
  if (new Set(rows.map((row) => row.providerId)).size !== 1)
    throw new BadRequestException('Select accounts from one Provider');
  if (!config) return;
  for (const row of rows) {
    const plan = planOf({ plan: row.plan, planChoice: planChoice ?? row.planChoice });
    if (
      !supportsWarmUp(row.reader) ||
      !warmUpModel(snapshot, { ...row, plan }, config.upstreamModelId)
    ) {
      throw new BadRequestException(
        'Choose an eligible chat model for the five-hour quota of every selected account',
      );
    }
  }
}

export function scheduledNow(config: WarmUp, state: WarmUpState, now: number): boolean {
  if (config.mode !== 'scheduled' || state.lastScheduledMinute === Math.floor(now / MINUTE_MS))
    return false;
  const { minuteOfDay } = wallClockAt(new Date(now), config.timeZone);
  return config.times.some((time) => minuteOfDayOf(time) === minuteOfDay);
}

export function checkCycle(
  state: WarmUpState,
  quota: ProviderAccountQuota,
  manualReset: Date | null,
  now: number,
): string | null {
  if (quota.quotaError || !quota.quotaCheckedAt) return 'Quota reading failed';
  const meter = quota.quotaMeters.find((item) => item.key === '5h' && item.scope === null);
  if (!meter || meter.isUnlimited) return 'No finite five-hour quota';
  const next = meter.resetsAt?.getTime();
  if (!next || next <= now) return 'Missing or stale reset time';
  const prior = state.resetAt;
  const manual = manualReset?.getTime() ?? 0;
  const boundary = Math.max(prior && prior <= now ? prior : 0, manual);
  if (!state.since) {
    state.since = Math.max(manual, now - FIVE_HOURS_MS);
  }
  if (!prior) state.resetAt = next;
  if (meter.remainingPercent !== 100) {
    if (meter.remainingPercent !== null && meter.remainingPercent < 100) state.resetAt = next;
    delete state.retryAt;
    return 'Five-hour quota below 100%';
  }
  if (boundary > state.since) {
    state.since = Math.max(boundary, now - FIVE_HOURS_MS);
    state.attempts = 0;
    state.closed = false;
    delete state.retryAt;
    state.resetAt = next;
  }
  if (
    quota.quotaMeters.some(
      (item) =>
        item.scope === null &&
        !item.isUnlimited &&
        item.remainingPercent === 0 &&
        (!item.resetsAt || item.resetsAt.getTime() > now),
    )
  )
    return 'Quota exhausted';
  if (state.closed) return 'Cycle already complete';
  if ((state.attempts ?? 0) >= MAX_SENDS) return 'Retry limit reached';
  if (state.retryAt && state.retryAt > now) return 'Waiting to retry';
  return null;
}
