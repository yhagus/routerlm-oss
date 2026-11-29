import type { IncomingHttpHeaders } from 'node:http';
import type { ClientProtocol } from '@/db/schemas';
import type { InferenceRequest } from '@/inference/models/internal-format';

export interface ResponseCacheQuestion {
  apiKeyId: string;
  material: Buffer;
}

export interface AskedRequest {
  clientProtocol: ClientProtocol;
  apiKeyId: string;
  modelId: string;
  modelName: string;
  request: InferenceRequest;
}

export type ResponseCacheOutcome = 'hit' | 'miss' | 'bypass';

const NO_CACHE_DIRECTIVE = 'no-cache';

export function responseCacheQuestionOf({
  clientProtocol,
  apiKeyId,
  modelId,
  modelName,
  request,
}: AskedRequest): ResponseCacheQuestion {
  const serialized = JSON.stringify([clientProtocol, apiKeyId, modelId, modelName, request]);
  return { apiKeyId, material: Buffer.from(serialized, 'utf8') };
}

export function isLookupSkipped(headers: IncomingHttpHeaders): boolean {
  const cacheControl = headers['cache-control'];
  if (cacheControl === undefined) {
    return false;
  }
  return cacheControl
    .split(',')
    .some((directive) => directive.trim().toLowerCase() === NO_CACHE_DIRECTIVE);
}
