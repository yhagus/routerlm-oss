import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers } from '@/db/schemas';
import { cliIdentityHeaders } from '@/upstream/models/cli-identity';
import {
  type OauthLoginEndpoint,
  oauthLoginEndpointOf,
  oauthLoginRefreshes,
} from '@/upstream/models/oauth-device-grant';
import {
  needsRefresh,
  type OauthLoginLifetime,
  SIGN_IN_AGAIN_REASON,
} from '@/upstream/models/oauth-login';
import {
  apiKeyCredential,
  CredentialUnavailableError,
  NotAnOauthLoginError,
  type OauthLoginCredential,
  OauthLoginRefusedError,
  type ProviderAccountCredential,
} from '@/upstream/models/provider-account-credential';
import { storedOauthTokens } from '@/upstream/models/provider-account';
import type { DpopCredential } from '@/upstream/models/google-ai-plan';
import { OauthLoginClient } from './oauth-login-client';
import { OauthRefreshLock } from './oauth-refresh-lock';
import { ProviderAccountHealth } from './provider-account-health';
import { ProviderKeyCipher } from './provider-key-cipher';

interface StoredLogin extends OauthLoginLifetime {
  accessToken: string;
  refreshToken: string;
  dpop?: DpopCredential;
  endpoint: OauthLoginEndpoint;
}

export interface CredentialReadOptions {
  disablesRefusedLogin: boolean;
}

const DISABLES_REFUSED_LOGIN: CredentialReadOptions = { disablesRefusedLogin: true };

const dpopCredentialSchema = z.object({
  key: z.object({
    kty: z.string().min(1),
    crv: z.string().min(1),
    x: z.string().min(1),
    y: z.string().min(1),
    d: z.string().min(1),
  }),
  nonce: z.string().min(1).optional(),
});

type StoredCredential =
  | { kind: 'api-key'; key: string }
  | { kind: 'oauth-login'; login: StoredLogin };

@Injectable()
export class ProviderAccountCredentials {
  private readonly logger = new Logger(ProviderAccountCredentials.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly oauthLoginClient: OauthLoginClient,
    private readonly refreshLock: OauthRefreshLock,
    private readonly health: ProviderAccountHealth,
  ) {}

  async credentialOf(
    providerAccountId: string,
    options: CredentialReadOptions = DISABLES_REFUSED_LOGIN,
  ): Promise<ProviderAccountCredential> {
    const stored = await this.read(providerAccountId);
    if (stored.kind === 'api-key') {
      return apiKeyCredential(stored.key);
    }
    const { login } = stored;
    if (!oauthLoginRefreshes(login.endpoint) || !needsRefresh(login, new Date())) {
      return loginCredential(login);
    }
    try {
      return await this.refreshed(
        providerAccountId,
        (current) => needsRefresh(current, new Date()),
        options,
      );
    } catch (error) {
      if (error instanceof CredentialUnavailableError && login.expiresAt > new Date()) {
        this.logger.warn(
          `OAuth Login of Provider Account ${providerAccountId} not refreshed, ` +
            `using it while it lasts: ${error.message}`,
        );
        return loginCredential(login);
      }
      throw error;
    }
  }

  credentialAfterRejection(
    providerAccountId: string,
    rejectedAccessToken: string,
    options: CredentialReadOptions = DISABLES_REFUSED_LOGIN,
  ): Promise<OauthLoginCredential> {
    return this.refreshed(
      providerAccountId,
      (current) => current.accessToken === rejectedAccessToken,
      options,
    );
  }

  private refreshed(
    providerAccountId: string,
    isStale: (login: StoredLogin) => boolean,
    options: CredentialReadOptions,
  ): Promise<OauthLoginCredential> {
    return this.refreshLock.run(providerAccountId, async () => {
      const stored = await this.read(providerAccountId);
      if (stored.kind !== 'oauth-login') {
        throw new NotAnOauthLoginError();
      }
      if (!isStale(stored.login)) {
        return loginCredential(stored.login);
      }
      return loginCredential(await this.refresh(providerAccountId, stored.login, options));
    });
  }

  private async refresh(
    providerAccountId: string,
    login: StoredLogin,
    { disablesRefusedLogin }: CredentialReadOptions,
  ): Promise<StoredLogin> {
    const grantedAt = new Date();
    const refresh = await this.oauthLoginClient.refreshTokens(login.endpoint, {
      refreshToken: login.refreshToken,
      ...(login.dpop === undefined ? {} : { dpop: login.dpop }),
    });
    switch (refresh.kind) {
      case 'refreshed': {
        const columns = storedOauthTokens(this.keyCipher, refresh.tokens, grantedAt);
        await this.db
          .update(providerAccounts)
          .set(columns)
          .where(eq(providerAccounts.id, providerAccountId));
        return {
          accessToken: refresh.tokens.accessToken,
          refreshToken: refresh.tokens.refreshToken,
          ...(refresh.tokens.dpop === undefined ? {} : { dpop: refresh.tokens.dpop }),
          grantedAt,
          expiresAt: columns.oauthExpiresAt,
          endpoint: login.endpoint,
        };
      }
      case 'refused':
        if (disablesRefusedLogin) {
          await this.health.disable(
            providerAccountId,
            SIGN_IN_AGAIN_REASON,
            `unauthorized: the auth host refused to refresh the OAuth Login (${refresh.reason})`,
          );
        }
        throw new OauthLoginRefusedError(
          `The auth host refused to refresh the OAuth Login (${refresh.reason})`,
        );
      case 'unanswered':
        throw new CredentialUnavailableError(
          `The auth host did not refresh the OAuth Login (${refresh.reason})`,
        );
    }
  }

  private async read(providerAccountId: string): Promise<StoredCredential> {
    const [account] = await this.db
      .select({
        credentialKind: providerAccounts.credentialKind,
        encryptedKey: providerAccounts.encryptedKey,
        encryptedAccessToken: providerAccounts.oauthEncryptedAccessToken,
        encryptedRefreshToken: providerAccounts.oauthEncryptedRefreshToken,
        encryptedDpopKey: providerAccounts.oauthEncryptedDpopKey,
        grantedAt: providerAccounts.oauthGrantedAt,
        expiresAt: providerAccounts.oauthExpiresAt,
        region: providerAccounts.oauthRegion,
        deviceId: providerAccounts.oauthDeviceId,
        endpoints: providers.endpoints,
        registration: providerAccounts.oauthRegistration,
        oauthLogin: providers.oauthLogin,
      })
      .from(providerAccounts)
      .innerJoin(providers, eq(providers.id, providerAccounts.providerId))
      .where(eq(providerAccounts.id, providerAccountId));
    if (!account) {
      throw new NotFoundException('Provider Account not found');
    }
    if (account.credentialKind === 'api-key') {
      if (account.encryptedKey === null) {
        throw new CredentialUnavailableError('Provider Account holds no credential');
      }
      return { kind: 'api-key', key: this.keyCipher.decrypt(account.encryptedKey) };
    }
    const { encryptedAccessToken, encryptedRefreshToken, expiresAt, deviceId } = account;
    if (
      encryptedAccessToken === null ||
      encryptedRefreshToken === null ||
      expiresAt === null ||
      deviceId === null
    ) {
      throw new CredentialUnavailableError('Provider Account holds no credential');
    }
    if (account.oauthLogin === null) {
      throw new CredentialUnavailableError('The Provider no longer offers OAuth Login');
    }
    const endpoint = oauthLoginEndpointOf(account.oauthLogin, account.region, deviceId);
    if (endpoint === null) {
      throw new CredentialUnavailableError('The OAuth Login names no region of the Provider');
    }
    if (account.registration && endpoint.flow !== 'openai-codex') {
      throw new CredentialUnavailableError('ChatGPT registrations require the ChatGPT OAuth flow');
    }
    if (endpoint.flow === 'openai-codex') {
      if (
        endpoint.issuer === 'https://auth.openai.com' &&
        account.endpoints.some(
          (e) =>
            e.kind !== 'chat' ||
            e.protocol !== 'openai-responses' ||
            e.baseUrl.replace(/\/+$/, '') !== 'https://api.openai.com/v1',
        )
      ) {
        throw new CredentialUnavailableError(
          'ChatGPT plan usage requires the public OpenAI Responses endpoint',
        );
      }
      if (!account.registration || account.registration.issuer !== endpoint.issuer) {
        throw new CredentialUnavailableError('Sign in again with ChatGPT to register RouterLM');
      }
      endpoint.registration = account.registration;
    }
    return {
      kind: 'oauth-login',
      login: {
        accessToken: this.keyCipher.decrypt(encryptedAccessToken),
        refreshToken: this.keyCipher.decrypt(encryptedRefreshToken),
        ...dpopOf(this.keyCipher, account.encryptedDpopKey),
        grantedAt: account.grantedAt,
        expiresAt,
        endpoint,
      },
    };
  }
}

function dpopOf(
  keyCipher: ProviderKeyCipher,
  encrypted: string | null,
): { dpop: DpopCredential } | Record<string, never> {
  if (encrypted === null) {
    return {};
  }
  const decrypted: unknown = JSON.parse(keyCipher.decrypt(encrypted));
  const parsed = dpopCredentialSchema.safeParse(decrypted);
  return parsed.success ? { dpop: parsed.data } : {};
}

function loginCredential({ accessToken, expiresAt, endpoint }: StoredLogin): OauthLoginCredential {
  return {
    kind: 'oauth-login',
    secret: accessToken,
    identityHeaders: identityHeadersOf(endpoint),
    promptCacheKeyHeaderNames: [],
    expiresAt,
  };
}

function identityHeadersOf(endpoint: OauthLoginEndpoint): Record<string, string> {
  switch (endpoint.flow) {
    case 'kimi-code':
      return cliIdentityHeaders(endpoint.identity);
    case 'openai-codex':
      return { 'user-agent': 'RouterLM' };
    case 'freepi':
      return {};
    case 'google-ai-plan':
      return {};
    case 'perch':
      return {};
  }
}
