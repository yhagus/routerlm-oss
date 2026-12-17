import { sql } from 'drizzle-orm';
import type { WarmUpState } from '@/quota-meters/schemas/warm-up.schema';
import { providerAccounts } from '@/db/schemas';
import { SECOND_MS } from '@/libs/models/duration';
import type { CodexAccount } from './openai-codex-tokens';
import type { DpopCredential } from './google-ai-plan';
import type { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';

const KEY_HINT_LENGTH = 4;

export const providerAccountColumns = {
  id: providerAccounts.id,
  userId: providerAccounts.userId,
  providerId: providerAccounts.providerId,
  name: providerAccounts.name,
  credentialKind: providerAccounts.credentialKind,
  keyLastFour: providerAccounts.keyLastFour,
  oauthRegion: providerAccounts.oauthRegion,
  oauthEmail: providerAccounts.oauthEmail,
  plan: providerAccounts.plan,
  planCheckedAt: providerAccounts.planCheckedAt,
  planChoice: providerAccounts.planChoice,
  paysBeyondPlan: providerAccounts.paysBeyondPlan,
  concurrencyLimit: providerAccounts.concurrencyLimit,
  priority: providerAccounts.priority,
  isEnabled: providerAccounts.isEnabled,
  disabledReason: providerAccounts.disabledReason,
  lastError: providerAccounts.lastError,
  lastErrorAt: providerAccounts.lastErrorAt,
  continueWhenExhausted: providerAccounts.continueWhenExhausted,
  warmUp: providerAccounts.warmUp,
  warmUpState: sql<WarmUpState>`${providerAccounts.warmUpState} - 'claim' - 'claimUntil'`,
  quotaCheckedAt: providerAccounts.quotaCheckedAt,
  quotaError: providerAccounts.quotaError,
  createdAt: providerAccounts.createdAt,
  updatedAt: providerAccounts.updatedAt,
};

export type ProviderAccount = Omit<
  typeof providerAccounts.$inferSelect,
  | 'warmUpResetAt'
  | 'encryptedKey'
  | 'oauthEncryptedAccessToken'
  | 'oauthEncryptedRefreshToken'
  | 'oauthGrantedAt'
  | 'oauthExpiresAt'
  | 'oauthDeviceId'
  | 'oauthEncryptedIdToken'
  | 'oauthEncryptedDpopKey'
  | 'oauthRegistration'
  | 'oauthAccountId'
>;

type StoredKey = { encryptedKey: string; keyLastFour: string };

export function storedKey(keyCipher: ProviderKeyCipher, key: string): StoredKey {
  return { encryptedKey: keyCipher.encrypt(key), keyLastFour: key.slice(-KEY_HINT_LENGTH) };
}

export interface OauthTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  registration?: NonNullable<typeof providerAccounts.$inferSelect.oauthRegistration>;
  codexAccount?: CodexAccount;
  dpop?: DpopCredential;
}

type StoredOauthTokens = {
  oauthEncryptedAccessToken: string;
  oauthEncryptedRefreshToken: string;
  oauthGrantedAt: Date;
  oauthExpiresAt: Date;
  oauthRegistration?: NonNullable<typeof providerAccounts.$inferSelect.oauthRegistration>;
  oauthEncryptedIdToken?: string;
  oauthEncryptedDpopKey?: string;
  oauthAccountId?: string;
  oauthEmail?: string;
  plan?: string;
  planCheckedAt?: Date;
};

export function storedOauthTokens(
  keyCipher: ProviderKeyCipher,
  tokens: OauthTokens,
  grantedAt: Date,
): StoredOauthTokens {
  const stored: StoredOauthTokens = {
    ...(tokens.registration && { oauthRegistration: tokens.registration }),
    oauthEncryptedAccessToken: keyCipher.encrypt(tokens.accessToken),
    oauthEncryptedRefreshToken: keyCipher.encrypt(tokens.refreshToken),
    oauthGrantedAt: grantedAt,
    oauthExpiresAt: new Date(grantedAt.getTime() + tokens.expiresInSeconds * SECOND_MS),
    ...(tokens.dpop === undefined
      ? {}
      : { oauthEncryptedDpopKey: keyCipher.encrypt(JSON.stringify(tokens.dpop)) }),
  };
  const { codexAccount } = tokens;
  if (codexAccount === undefined) {
    return stored;
  }
  return {
    ...stored,
    oauthEncryptedIdToken: keyCipher.encrypt(codexAccount.idToken),
    ...(codexAccount.accountId === null ? {} : { oauthAccountId: codexAccount.accountId }),
    ...(codexAccount.email === null ? {} : { oauthEmail: codexAccount.email }),
    ...(codexAccount.planType === null
      ? {}
      : { plan: codexAccount.planType, planCheckedAt: grantedAt }),
  };
}
