import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { codexAccountOf, secondsUntilExpiryOf } from '@/upstream/models/openai-codex-tokens';
import { storedOauthTokens } from '@/upstream/models/provider-account';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import type { FakeReply } from './fake-upstream';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

export const ISSUER_PATH = '/auth';
export const TOKEN_PATH = `${ISSUER_PATH}/api/accounts/oauth/token`;
export const CLIENT_ID = 'oaiapp_issued';
export const ACCOUNT_ID = 'chatgpt-account-0123';
export const EMAIL = 'ada@example.com';
export const PLAN_TYPE = 'pro';

export function jwtWith(claims: Record<string, unknown>): string {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.signature`;
}

export function accessToken(label: string, lifetimeSeconds: number): string {
  return jwtWith({ label, exp: Math.floor(Date.now() / 1000) + lifetimeSeconds });
}

export function idToken(
  account: { accountId?: string; email?: string; planType?: string; profileEmail?: string } = {},
): string {
  return jwtWith({
    ...(account.email === undefined ? {} : { email: account.email }),
    ...(account.profileEmail === undefined
      ? {}
      : { 'https://api.openai.com/profile': { email: account.profileEmail } }),
    'https://api.openai.com/auth': {
      chatgpt_account_id: account.accountId ?? ACCOUNT_ID,
      chatgpt_plan_type: account.planType ?? PLAN_TYPE,
    },
  });
}

export function tokensReply(tokens: {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
}): FakeReply {
  return {
    kind: 'json',
    status: 200,
    body: {
      access_token: tokens.accessToken,
      ...(tokens.refreshToken === undefined ? {} : { refresh_token: tokens.refreshToken }),
      ...(tokens.idToken === undefined ? {} : { id_token: tokens.idToken }),
    },
  };
}

export async function offerCodexOauthLogin(
  db: Database,
  providerId: string,
  origin: string,
): Promise<void> {
  await db
    .update(providers)
    .set({
      oauthLogin: {
        flow: 'openai-codex',
        issuer: `${origin}${ISSUER_PATH}`,
      },
    })
    .where(eq(providers.id, providerId));
}

export interface InsertedCodexLogin {
  accessToken: string;
  refreshToken: string;
  priority?: number;
}

export async function addCodexLoginAccount(
  app: NestNodeApplication,
  db: Database,
  providerId: string,
  login: InsertedCodexLogin,
): Promise<string> {
  const [provider] = await db.select().from(providers).where(eq(providers.id, providerId));
  if (provider.oauthLogin?.flow !== 'openai-codex') throw new Error('Missing ChatGPT provider');
  const now = new Date();
  const codexAccount = codexAccountOf(idToken({ email: EMAIL }));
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
          registration: {
            clientId: CLIENT_ID,
            subject: 'user',
            issuer: provider.oauthLogin.issuer,
            scope: 'chatgpt.tokens.use.direct',
          },
          accessToken: login.accessToken,
          refreshToken: login.refreshToken,
          expiresInSeconds: secondsUntilExpiryOf(login.accessToken, now) ?? 0,
          ...(codexAccount === null ? {} : { codexAccount }),
        },
        now,
      ),
      oauthDeviceId: 'device-id-of-the-account',
      priority: login.priority ?? -1,
    })
    .returning({ id: providerAccounts.id });
  await app.get(SnapshotService).changed();
  return providerAccount.id;
}
