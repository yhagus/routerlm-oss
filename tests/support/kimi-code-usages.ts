import type { FakeReply } from './fake-upstream';

export const USAGES_PATH = '/v1/usages';

export interface UsagesLimit {
  used_ratio: number | string;
  reset_time: string;
}

export interface Usages {
  limit_5h?: UsagesLimit;
  limit_7d?: UsagesLimit;
  limit_month_total?: UsagesLimit;
  limit_month_code?: UsagesLimit;
}

export const ALL_LIMITS = {
  limit_5h: { used_ratio: 0.25, reset_time: '2026-11-15T16:00:00Z' },
  limit_7d: { used_ratio: 0.5, reset_time: '2026-11-20T00:00:00Z' },
  limit_month_total: { used_ratio: 0.125, reset_time: '2026-12-01T00:00:00+08:00' },
  limit_month_code: { used_ratio: 0.75, reset_time: '2026-12-01T00:00:00+08:00' },
} satisfies Usages;

export type BoosterWallet = Record<string, unknown>;

export const EMPTY_BOOSTER_WALLET = {
  balance: { type: 'BOOSTER', amount: '1000', amountLeft: '0' },
  monthlyChargeLimitEnabled: false,
} satisfies BoosterWallet;

export function usagesReply(
  usages: Usages = ALL_LIMITS,
  boosterWallet: BoosterWallet = EMPTY_BOOSTER_WALLET,
): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      usages,
      limits: [
        { window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { used_ratio: 1 } },
      ],
      boosterWallet,
    },
  };
}

export function usagesAtRatioReply(
  usedRatio: number,
  resetsAt: Date,
  boosterWallet: BoosterWallet = EMPTY_BOOSTER_WALLET,
): FakeReply {
  const limit = { used_ratio: usedRatio, reset_time: resetsAt.toISOString() };
  return usagesReply(
    {
      limit_5h: limit,
      limit_7d: limit,
      limit_month_total: limit,
      limit_month_code: limit,
    },
    boosterWallet,
  );
}
