export const RESPONSE_CACHE_KEY_PREFIX = 'routerlm:response-cache:';

export function responseCacheKeyOf(apiKeyId: string, entryId: string): string {
  return `${RESPONSE_CACHE_KEY_PREFIX}${apiKeyId}:${entryId}`;
}

export function responseCacheKeyPatternOf(apiKeyId: string): string {
  return `${RESPONSE_CACHE_KEY_PREFIX}${apiKeyId}:*`;
}
