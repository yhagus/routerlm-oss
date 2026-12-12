import { HttpClientError, HttpResponseError, HttpTimeoutError } from '@nestjs/http-client';
import { chatEndpointOf, providerQuirksSchema } from '@/catalog/schemas/catalog.schema';
import type { ProviderEndpoint, ProviderOauthLogin } from '@/db/schemas';
import type { ProviderAccountCredential } from '@/upstream/models/provider-account-credential';
import type { QuotaMeterReading } from './quota-meter';
import type { UsageResetPort } from './usage-reset';

export interface QuotaReader {
  read(
    credential: ProviderAccountCredential,
    provider: QuotaReaderProvider,
    account: QuotaReaderAccount,
  ): Promise<QuotaReading>;
  readonly usageResets?: UsageResetPort;
}

export interface QuotaReaderAccount {
  plan: string | null;
}

export interface QuotaReading {
  meters: QuotaMeterReading[];
  usageResetCount: number | null;
  hasOverflowCredits?: boolean | null;
}

export interface QuotaReaderProvider {
  baseUrl: string;
  quotaBaseUrl: string | undefined;
  oauthLogin?: ProviderOauthLogin | null;
}

export function quotaReaderProviderOf(provider: {
  endpoints: readonly ProviderEndpoint[];
  quirks: unknown;
  oauthLogin?: ProviderOauthLogin | null;
}): QuotaReaderProvider {
  const chatEndpoint = chatEndpointOf(provider.endpoints);
  if (chatEndpoint === undefined) {
    throw new QuotaReadError('The Provider has no chat endpoint to reach its quota endpoints from');
  }
  const { quotaBaseUrl } = providerQuirksSchema.parse(provider.quirks);
  return { baseUrl: chatEndpoint.baseUrl, quotaBaseUrl, oauthLogin: provider.oauthLogin };
}

export class QuotaReadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = QuotaReadError.name;
  }
}

const BODY_SNIPPET_LENGTH = 200;

function bodySnippetOf(body: unknown): string | null {
  if (body === undefined || body === null) {
    return null;
  }
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const trimmed = text.trim();
  if (trimmed === '' || trimmed === '{}' || trimmed === '[]' || trimmed === 'null') {
    return null;
  }
  return trimmed.length <= BODY_SNIPPET_LENGTH
    ? trimmed
    : `${trimmed.slice(0, BODY_SNIPPET_LENGTH)}...`;
}

export function asQuotaReadError(error: unknown, endpointName: string): QuotaReadError {
  if (error instanceof HttpTimeoutError) {
    return new QuotaReadError(
      `The ${endpointName} endpoint timed out after ${error.timeoutMs} ms`,
      { cause: error },
    );
  }
  if (error instanceof HttpResponseError) {
    const snippet = bodySnippetOf(error.body);
    return new QuotaReadError(
      `The ${endpointName} endpoint answered HTTP ${error.status}${snippet === null ? '' : `: ${snippet}`}`,
      { cause: error },
    );
  }
  if (error instanceof HttpClientError) {
    return new QuotaReadError(
      `The ${endpointName} endpoint could not be reached: ${error.message}`,
      { cause: error },
    );
  }
  throw error;
}
