import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { HttpClient, InjectHttpClient } from '@nestjs/http-client';
import { z } from 'zod';
import type { ProviderAccountCredential } from '@/upstream/models/provider-account-credential';
import type { QuotaMeterReading } from '@/quota-meters/models/quota-meter';
import {
  asQuotaReadError,
  type QuotaReader,
  type QuotaReaderAccount,
  type QuotaReaderProvider,
  type QuotaReading,
  QuotaReadError,
} from '@/quota-meters/models/quota-reader';
import { QUOTA_READER_HTTP_CLIENT } from './quota-reader-http-client';

const USAGE_PATH = '/v2/billing/meter/get-user-resource';

const FULL_PERCENT = 100;
const PERCENT_DECIMALS = 4;
const CST_OFFSET = '+08:00';
const CREDITS_KEY = 'credits';
const CREDITS_LABEL = 'Credits';
const CLIENT_USER_AGENT = 'WorkBuddy/5.11.7';
const CLIENT_VERSION = '5.11.7';
const CLIENT_PRODUCT = 'workbuddy-ai';
const API_KEY_PREFIXES = ['ck_', 'pt_'];
const LIVE_PACK_STATUS = 0;
const EXPIRED_PACK_STATUS = 3;
const RECENT_EXPIRED_PACKS = 30;

const numberish = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^-?\d+(\.\d+)?$/)
    .transform(Number),
]);

const packSchema = z.looseObject({
  Status: numberish.nullish(),
  CapacitySize: numberish.nullish(),
  CapacitySizePrecise: numberish.nullish(),
  CapacityRemain: numberish.nullish(),
  CapacityRemainPrecise: numberish.nullish(),
  CapacityUsed: numberish.nullish(),
  CapacityUsedPrecise: numberish.nullish(),
  CycleCapacitySize: numberish.nullish(),
  CycleCapacitySizePrecise: numberish.nullish(),
  CycleCapacityRemain: numberish.nullish(),
  CycleCapacityRemainPrecise: numberish.nullish(),
  CycleCapacityUsed: numberish.nullish(),
  CycleCapacityUsedPrecise: numberish.nullish(),
  AccountId: numberish.nullish(),
  PackageName: z.string().nullish(),
  PackageCode: z.string().nullish(),
  ExpiredTime: z.string().nullish(),
  DeductionEndTime: numberish.nullish(),
  CycleEndTime: z.string().nullish(),
});
type UsagePack = z.infer<typeof packSchema>;

const usageResponseSchema = z.looseObject({
  code: z.number().optional(),
  msg: z.string().optional(),
  data: z
    .looseObject({
      Response: z.looseObject({
        Data: z.looseObject({
          TotalCount: numberish.nullish(),
          Accounts: z.array(packSchema).nullish(),
        }),
      }),
    })
    .nullish(),
});
type UsageData = NonNullable<z.infer<typeof usageResponseSchema>['data']>['Response']['Data'];

@Injectable()
export class WorkBuddyQuotaReader implements QuotaReader {
  constructor(@InjectHttpClient(QUOTA_READER_HTTP_CLIENT) private readonly http: HttpClient) {}

  async read(
    { secret }: ProviderAccountCredential,
    { baseUrl }: QuotaReaderProvider,
    { plan }: QuotaReaderAccount,
  ): Promise<QuotaReading> {
    const body = await this.fetchUsage(secret, baseUrl);
    const parsed = usageResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new QuotaReadError('WorkBuddy answered the quota reading in an unknown shape', {
        cause: parsed.error,
      });
    }
    const { code, msg, data } = parsed.data;
    if (code !== undefined && code !== 0) {
      throw new QuotaReadError(
        `WorkBuddy answered the quota reading with code ${code}: ${msg ?? 'no message'}`,
      );
    }
    const packs = data?.Response.Data;
    if (packs === undefined) {
      throw new QuotaReadError('WorkBuddy answered the quota reading without a credit allowance', {
        cause: parsed.data,
      });
    }
    return {
      meters: metersOf({ Accounts: packsOf(packs, plan) }, new Date()),
      usageResetCount: null,
    };
  }

  private async fetchUsage(secret: string, baseUrl: string): Promise<unknown> {
    const base = new URL(baseUrl);
    const userId = userIdOf(secret);
    try {
      const response = await this.http.post(`${base.origin}${USAGE_PATH}`, {
        json: {
          PageNumber: 1,
          PageSize: 100,
          ProductCode: 'p_tcaca',
          Status: [LIVE_PACK_STATUS, EXPIRED_PACK_STATUS],
        },
        headers: {
          authorization: `Bearer ${secret}`,
          'x-api-key': secret,
          accept: 'application/json, text/plain, */*',
          'accept-language': 'en-US',
          'user-agent': CLIENT_USER_AGENT,
          origin: base.origin,
          referer: `${base.origin}/`,
          'x-requested-with': 'XMLHttpRequest',
          'x-codebuddy-request': '1',
          'x-domain': base.host,
          'x-request-id': randomBytes(16).toString('hex'),
          'x-user-id': userId,
          'x-no-enterprise-id': '1',
          'x-client-version': CLIENT_VERSION,
          'x-client-platform': 'web',
          'x-client-product': CLIENT_PRODUCT,
          'x-machine-id': derivedIdOf(userId, 'machine'),
          'x-session-id': derivedIdOf(userId, 'session'),
        },
      });
      return response.data;
    } catch (error) {
      throw asQuotaReadError(error, 'WorkBuddy quota');
    }
  }
}

function packsOf(data: UsageData, plan: string | null): UsagePack[] {
  const packs = data.Accounts ?? [];
  if (plan?.toLowerCase() !== 'pro') {
    return packs;
  }
  return packs.filter((pack) => !isFreePlanPack(pack));
}

function isFreePlanPack(pack: UsagePack): boolean {
  return /\bfree\b.*\bplan\b/i.test(pack.PackageName ?? '');
}

function metersOf(data: UsageData, now: Date): QuotaMeterReading[] {
  const packs = (data.Accounts ?? []).filter((pack) => pack.Status === LIVE_PACK_STATUS);
  const size = packs.reduce((total, pack) => total + sizeOf(pack), 0);
  const remain = packs.reduce((total, pack) => total + Math.min(sizeOf(pack), remainOf(pack)), 0);
  const expired = (data.Accounts ?? [])
    .filter((pack) => pack.Status === EXPIRED_PACK_STATUS)
    .flatMap((pack, index) => {
      const expiry = expiryOf(pack);
      return expiry === null ? [] : [{ pack, index, expiry }];
    })
    .sort((first, second) => second.expiry.getTime() - first.expiry.getTime())
    .slice(0, RECENT_EXPIRED_PACKS);
  return [
    {
      key: CREDITS_KEY,
      label: CREDITS_LABEL,
      unit: 'credits',
      used: Math.max(0, size - remain),
      limit: size,
      remainingPercent: remainingPercentOf(remain, size),
      isUnlimited: false,
      windowSeconds: null,
      resetsAt: nextResetOf(packs, now),
      scope: null,
      raw: data,
    },
    ...packs.map((pack, index) => packMeterOf(pack, index, now)),
    ...expired.map(({ pack, index, expiry }) => expiredMeterOf(pack, index, expiry)),
  ];
}

function packMeterOf(pack: UsagePack, index: number, now: Date): QuotaMeterReading {
  const size = sizeOf(pack);
  const remain = Math.min(size, remainOf(pack));
  const identity = identityOf(pack, index);
  return {
    key: `pack:${identity}`,
    label: pack.PackageName ?? 'Credit pack',
    unit: 'credits',
    used: Math.max(0, size - remain),
    limit: size,
    remainingPercent: remainingPercentOf(remain, size),
    isUnlimited: false,
    windowSeconds: null,
    resetsAt: nextResetOf([pack], now),
    scope: identity,
    raw: pack,
  };
}

function sizeOf(pack: UsagePack): number {
  return (
    pack.CycleCapacitySizePrecise ??
    pack.CycleCapacitySize ??
    pack.CapacitySizePrecise ??
    pack.CapacitySize ??
    0
  );
}

function remainOf(pack: UsagePack): number {
  return (
    pack.CycleCapacityRemainPrecise ??
    pack.CycleCapacityRemain ??
    pack.CapacityRemainPrecise ??
    pack.CapacityRemain ??
    0
  );
}

function expiredMeterOf(pack: UsagePack, index: number, expiry: Date): QuotaMeterReading {
  const size = sizeOf(pack);
  const remain = Math.min(size, remainOf(pack));
  const identity = identityOf(pack, index);
  return {
    key: `expired:${identity}`,
    label: pack.PackageName ?? 'Credit pack',
    unit: 'credits',
    used: Math.max(0, size - remain),
    limit: size,
    remainingPercent: 0,
    isUnlimited: false,
    windowSeconds: null,
    resetsAt: expiry,
    scope: `expired:${identity}`,
    raw: pack,
  };
}

function identityOf(pack: UsagePack, index: number): string {
  if (pack.AccountId !== null && pack.AccountId !== undefined) {
    return String(pack.AccountId);
  }
  return `${pack.PackageCode ?? 'pack'}-${index}`;
}

function expiryOf(pack: UsagePack): Date | null {
  if (pack.DeductionEndTime !== null && pack.DeductionEndTime !== undefined) {
    const fromEpoch = new Date(pack.DeductionEndTime);
    if (!Number.isNaN(fromEpoch.getTime())) {
      return fromEpoch;
    }
  }
  return parseCstTime(pack.ExpiredTime) ?? parseCstTime(pack.CycleEndTime);
}

function remainingPercentOf(remain: number, size: number): number {
  if (size <= 0) {
    return 0;
  }
  const percent = (remain / size) * FULL_PERCENT;
  return Number(Math.min(FULL_PERCENT, Math.max(0, percent)).toFixed(PERCENT_DECIMALS));
}

function nextResetOf(packs: UsagePack[], now: Date): Date | null {
  const resets = packs.flatMap((pack) => {
    const reset = parseCstTime(pack.CycleEndTime);
    return reset !== null && reset > now ? [reset] : [];
  });
  return resets.length === 0 ? null : new Date(Math.min(...resets.map((reset) => reset.getTime())));
}

function userIdOf(secret: string): string {
  const prefix = API_KEY_PREFIXES.find((candidate) => secret.startsWith(candidate));
  const rest = prefix === undefined ? secret : secret.slice(prefix.length);
  const id = (rest.split('.')[0] ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  return `apikey-${id}`;
}

function derivedIdOf(userId: string, salt: string): string {
  const hex = createHash('md5').update(`${salt}:${userId}`).digest('hex');
  const shaped = `${hex.slice(0, 12)}4${hex.slice(13, 16)}a${hex.slice(17)}`;
  return `${shaped.slice(0, 8)}-${shaped.slice(8, 12)}-${shaped.slice(12, 16)}-${shaped.slice(16, 20)}-${shaped.slice(20)}`;
}

function parseCstTime(raw: string | null | undefined): Date | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(raw.trim());
  if (match === null) {
    return null;
  }
  const parsed = new Date(`${match[1]}T${match[2]}${CST_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
