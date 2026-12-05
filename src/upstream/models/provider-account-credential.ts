interface CredentialSecret {
  secret: string;
  identityHeaders: Record<string, string>;
  promptCacheKeyHeaderNames: readonly string[];
}

export interface ApiKeyCredential extends CredentialSecret {
  kind: 'api-key';
}

export interface OauthLoginCredential extends CredentialSecret {
  kind: 'oauth-login';
  expiresAt: Date;
}

export type ProviderAccountCredential = ApiKeyCredential | OauthLoginCredential;

export function apiKeyCredential(key: string): ApiKeyCredential {
  return { kind: 'api-key', secret: key, identityHeaders: {}, promptCacheKeyHeaderNames: [] };
}

export function promptCacheKeyHeadersOf(
  { promptCacheKeyHeaderNames }: ProviderAccountCredential,
  promptCacheKey: string,
): Record<string, string> {
  return Object.fromEntries(promptCacheKeyHeaderNames.map((name) => [name, promptCacheKey]));
}

export class CredentialUnavailableError extends Error {}

export class OauthLoginRefusedError extends Error {}

export class NotAnOauthLoginError extends CredentialUnavailableError {
  constructor() {
    super('Provider Account holds no OAuth Login');
  }
}
