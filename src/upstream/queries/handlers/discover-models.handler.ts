import { BadGatewayException, BadRequestException, NotFoundException } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { HttpClient, InjectHttpClient, HttpTimeoutError } from '@nestjs/http-client';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers, upstreamModels, type AuthStyle } from '@/db/schemas';
import { ownedBy } from '@/libs/models/workspace-ownership';
import { upstreamAuthHeaders } from '@/inference/protocols/converters';
import { ProviderAccountCredentials } from '@/upstream/providers/provider-account-credentials';
import {
  discoveryTarget,
  listingUrls,
  preview,
  type Preview,
} from '@/upstream/models/model-discovery';
import { DiscoverModelsQuery } from '@/upstream/queries/impl/discover-models.query';

function failure(status: number, authenticated: boolean) {
  switch (status) {
    case 401:
      return authenticated
        ? 'The provider rejected the credential. Check the selected account.'
        : 'Authentication required. Select a Provider Account and try again.';
    case 403:
      return 'Permission denied. Check model listing access.';
    case 404:
    case 405:
      return 'Model listing unavailable. Check the endpoint path or add models manually.';
    case 429:
      return 'Provider rate limit reached. Try again later.';
    default:
      return `Model listing failed (HTTP ${status}). Check the provider and try again.`;
  }
}

@QueryHandler(DiscoverModelsQuery)
export class DiscoverModelsHandler implements IQueryHandler<DiscoverModelsQuery> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectHttpClient('model-discovery') private readonly http: HttpClient,
    private readonly credentials: ProviderAccountCredentials,
  ) {}
  async execute({ ownerId, input }: DiscoverModelsQuery): Promise<Preview> {
    const { providerId, protocol, accountId } = input;
    const [provider] = await this.db
      .select()
      .from(providers)
      .where(ownedBy(providers, providerId, ownerId));
    if (!provider) throw new NotFoundException('Custom Provider not found');
    const { endpoint, revision } = discoveryTarget(provider, protocol);
    const headers = accountId
      ? await this.headers(ownerId, providerId, accountId, provider.authStyle)
      : {};
    const urls = listingUrls(endpoint);
    const signal = AbortSignal.timeout(15000);
    for (const [index, url] of urls.entries()) {
      const response = await this.http
        .get(url, {
          headers: { accept: 'application/json', ...headers },
          responseType: 'text',
          signal,
        })
        .catch((error: unknown) => {
          throw new BadGatewayException(
            signal.aborted || error instanceof HttpTimeoutError
              ? 'Provider timed out. Try again.'
              : 'Could not reach the provider. Check the endpoint and try again.',
          );
        });
      if ((response.status === 404 || response.status === 405) && index + 1 < urls.length) continue;
      if (response.status < 200 || response.status >= 300)
        throw new BadGatewayException(failure(response.status, !!accountId));
      let body: unknown;
      try {
        body = JSON.parse(response.data);
      } catch {
        throw new BadGatewayException(
          'The provider returned invalid JSON. Check the listing path.',
        );
      }
      const stored = await this.db
        .select()
        .from(upstreamModels)
        .where(and(eq(upstreamModels.providerId, providerId), eq(upstreamModels.userId, ownerId)));
      return { revision, url, ...preview(body, endpoint, stored) };
    }
    throw new BadGatewayException('No model listing available.');
  }
  private async headers(ownerId: string, providerId: string, accountId: string, style: AuthStyle) {
    const [account] = await this.db
      .select({ id: providerAccounts.id })
      .from(providerAccounts)
      .where(
        and(
          ownedBy(providerAccounts, accountId, ownerId),
          eq(providerAccounts.providerId, providerId),
          eq(providerAccounts.isEnabled, true),
        ),
      );
    if (!account) throw new BadRequestException('Select an enabled account for this Provider.');
    try {
      const credential = await this.credentials.credentialOf(account.id, {
        disablesRefusedLogin: false,
      });
      return upstreamAuthHeaders(style, credential.secret);
    } catch {
      throw new BadRequestException('Credential unavailable. Check the selected Provider Account.');
    }
  }
}
