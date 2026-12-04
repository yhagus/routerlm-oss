import { Injectable } from '@nestjs/common';
import { type HttpClient, InjectHttpClient } from '@nestjs/http-client';
import { z } from 'zod';
import type { ProviderAccountCredential } from '@/upstream/models/provider-account-credential';
import type { QuotaMeterReading } from '@/quota-meters/models/quota-meter';
import {
  asQuotaReadError,
  type QuotaReader,
  type QuotaReaderProvider,
  type QuotaReading,
  QuotaReadError,
} from '@/quota-meters/models/quota-reader';
import { QUOTA_READER_HTTP_CLIENT } from './quota-reader-http-client';

const ME_PATH = '/me';
const FULL_PERCENT = 100;
const PERCENT_DECIMALS = 4;

const meSchema = z.object({
  handle: z.string().nullish(),
  consent_version: z.string().nullish(),
  allowance_credits: z.number().nonnegative().nullish(),
  remaining_credits_today: z.number().nullish(),
  refill_at: z.iso.datetime({ offset: true }).nullish(),
});

type Me = z.infer<typeof meSchema>;

@Injectable()
export class FreePiQuotaReader implements QuotaReader {
  constructor(@InjectHttpClient(QUOTA_READER_HTTP_CLIENT) private readonly http: HttpClient) {}

  async read(
    { secret: accessToken }: ProviderAccountCredential,
    { baseUrl, oauthLogin }: QuotaReaderProvider,
  ): Promise<QuotaReading> {
    const body = await this.fetchMe(accessToken, baseUrl);
    const parsed = meSchema.safeParse(body);
    if (!parsed.success) {
      throw new QuotaReadError('FreePi answered the quota reading in an unknown shape', {
        cause: parsed.error,
      });
    }
    const me = parsed.data;
    if (oauthLogin?.flow === 'freepi' && me.consent_version != null) {
      if (me.consent_version !== oauthLogin.consentVersion) {
        throw new QuotaReadError(
          `FreePi records consent version ${me.consent_version}, but the Provider's sign-in sends ${oauthLogin.consentVersion}: sign the Provider Account in again`,
        );
      }
    }
    return { meters: [meterOf(me)], usageResetCount: null };
  }

  private async fetchMe(accessToken: string, baseUrl: string): Promise<unknown> {
    const { origin } = new URL(baseUrl);
    try {
      const response = await this.http.get(`${origin}${ME_PATH}`, {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      });
      return response.data;
    } catch (error) {
      throw asQuotaReadError(error, 'FreePi quota');
    }
  }
}

function meterOf(me: Me): QuotaMeterReading {
  const { allowance_credits: allowance, remaining_credits_today: remaining } = me;
  if (allowance == null || remaining == null) {
    throw new QuotaReadError('FreePi answered the quota reading without a daily allowance');
  }
  const used = Math.max(0, allowance - remaining);
  return {
    key: 'daily-credits',
    label: 'Daily credits',
    unit: 'credits',
    used,
    limit: allowance,
    remainingPercent:
      allowance === 0
        ? 0
        : Number(((remaining / allowance) * FULL_PERCENT).toFixed(PERCENT_DECIMALS)),
    isUnlimited: false,
    windowSeconds: null,
    resetsAt: me.refill_at == null ? null : new Date(me.refill_at),
    scope: null,
    raw: me,
  };
}
