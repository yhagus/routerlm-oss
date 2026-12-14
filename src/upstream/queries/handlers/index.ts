import { ListCatalogProvidersHandler } from './list-catalog-providers.handler';
import { DiscoverModelsHandler } from './discover-models.handler';
import { GetProviderAccountCredentialHandler } from './get-provider-account-credential.handler';
import { GetOauthSignInHandler } from './get-oauth-sign-in.handler';
import { ListProviderAccountsHandler } from './list-provider-accounts.handler';
import { ListProvidersHandler } from './list-providers.handler';
import { ListUpstreamModelsHandler } from './list-upstream-models.handler';
import { RequireOwnedProviderAccountHandler } from './require-owned-provider-account.handler';

export const QueryHandlers = [
  ListCatalogProvidersHandler,
  DiscoverModelsHandler,
  ListProvidersHandler,
  ListUpstreamModelsHandler,
  ListProviderAccountsHandler,
  GetOauthSignInHandler,
  GetProviderAccountCredentialHandler,
  RequireOwnedProviderAccountHandler,
];
