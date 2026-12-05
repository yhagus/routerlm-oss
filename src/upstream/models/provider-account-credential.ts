export interface ProviderAccountCredential {
  secret: string;
  identityHeaders: Record<string, string>;
  promptCacheKeyHeaderNames: readonly string[];
  expiresAt: Date | null;
}

export function apiKeyCredential(key: string): ProviderAccountCredential {
  return { secret: key, identityHeaders: {}, promptCacheKeyHeaderNames: [], expiresAt: null };
}

export function promptCacheKeyHeadersOf(
  { promptCacheKeyHeaderNames }: ProviderAccountCredential,
  promptCacheKey: string,
): Record<string, string> {
  return Object.fromEntries(promptCacheKeyHeaderNames.map((name) => [name, promptCacheKey]));
}

export class CredentialUnavailableError extends Error {}

export class OauthLoginRefusedError extends Error {}

export class NotAnOauthLoginError extends CredentialUnavailableError {}
