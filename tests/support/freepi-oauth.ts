import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { storedOauthTokens } from '@/upstream/models/provider-account';
import { NO_REFRESH_TOKEN } from '@/upstream/providers/freepi-login-client';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import type { FakeReply } from './fake-upstream';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

export const CONNECT_START_PATH = '/auth/connect/start';
export const CONNECT_POLL_PATH = '/auth/connect/poll';
export const ME_PATH = '/me';

export const SESSION_ID = '5ab92096-c3c7-439b-9ce2-5985c5247a1c';
export const POLL_SECRET = 'poll-secret-0123456789';
export const CONFIRM_CODE = '2XQZ-WM55';
export const CONNECT_URL = 'https://freepi.ai/connect#t=one-time-secret';

export const CONSENT_VERSION = '4';
export const NINETY_DAYS_SECONDS = 90 * 24 * 60 * 60;

function freepiToken(lifetimeSeconds: number): string {
  const issuedAt = 1796381867;
  const encode = (value: object): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const claims = { iat: issuedAt, exp: issuedAt + lifetimeSeconds };
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.not-a-real-signature`;
}

export const ACCESS_TOKEN = freepiToken(NINETY_DAYS_SECONDS);

export function connectStartReply(timing: { expiresIn: number; interval?: number }): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      session_id: SESSION_ID,
      poll_secret: POLL_SECRET,
      token: 'one-time-secret',
      confirm_code: CONFIRM_CODE,
      connect_url: CONNECT_URL,
      expires_in: timing.expiresIn,
      interval: timing.interval,
    },
  };
}

export function pendingReply(): FakeReply {
  return { kind: 'json', status: 200, body: { status: 'pending' } };
}

export function grantedReply(
  tokens: { accessToken?: string; lifetimeSeconds?: number } = {},
): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      token: tokens.accessToken ?? freepiToken(tokens.lifetimeSeconds ?? NINETY_DAYS_SECONDS),
    },
  };
}

export function deniedReply(): FakeReply {
  return {
    kind: 'json',
    status: 403,
    body: { code: 'denied', message: 'The user pressed Cancel' },
  };
}

export function expiredReply(): FakeReply {
  return { kind: 'json', status: 410, body: { code: 'expired', message: 'The session expired' } };
}

export function meReply(me: {
  handle?: string;
  consentVersion?: string;
  allowanceCredits?: number;
  remainingCreditsToday?: number;
  refillAt?: string;
}): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      user_id: SESSION_ID,
      handle: me.handle ?? 'edu-af13ad',
      consent_version: me.consentVersion ?? CONSENT_VERSION,
      allowance_credits: me.allowanceCredits ?? 4000,
      remaining_credits_today: me.remainingCreditsToday ?? 4000,
      refill_at: me.refillAt ?? '2026-12-05T00:00:00.000Z',
      lane: 'standard',
    },
  };
}

export const DEVICE_ID = 'device-id-0123456789abcdef';

export async function offerFreePiOauthLogin(
  db: Database,
  providerId: string,
  authHost: string,
): Promise<void> {
  await db
    .update(providers)
    .set({
      oauthLogin: { flow: 'freepi', authHost, consentVersion: CONSENT_VERSION },
    })
    .where(eq(providers.id, providerId));
}

export async function addFreePiLoginAccount(
  app: NestNodeApplication,
  db: Database,
  providerId: string,
  login: {
    accessToken?: string;
    lifetimeSeconds?: number;
    ageSeconds?: number;
    deviceId?: string;
    priority?: number;
  } = {},
): Promise<string> {
  const grantedAt = new Date(Date.now() - (login.ageSeconds ?? 0) * 1000);
  const [providerAccount] = await db
    .insert(providerAccounts)
    .values({
      userId: await workspaceOwnerId(app),
      providerId,
      name: 'signed in',
      credentialKind: 'oauth-login',
      ...storedOauthTokens(
        app.get(ProviderKeyCipher),
        {
          accessToken: login.accessToken ?? ACCESS_TOKEN,
          refreshToken: NO_REFRESH_TOKEN,
          expiresInSeconds: login.lifetimeSeconds ?? NINETY_DAYS_SECONDS,
        },
        grantedAt,
      ),
      oauthDeviceId: login.deviceId ?? DEVICE_ID,
      priority: login.priority ?? -1,
    })
    .returning({ id: providerAccounts.id });
  await app.get(SnapshotService).changed();
  return providerAccount.id;
}
