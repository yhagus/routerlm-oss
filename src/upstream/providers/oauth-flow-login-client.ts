import type {
  DeviceAuthorization,
  OauthLoginEndpoint,
  PendingDeviceCode,
  TokenPoll,
  TokenRefresh,
  TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import type { BrowserAuthorization, PendingBrowserSignIn } from '@/upstream/models/google-ai-plan';

interface OauthFlowRefresh<Endpoint extends OauthLoginEndpoint> {
  refreshTokens(endpoint: Endpoint, input: TokenRefreshInput): Promise<TokenRefresh>;
}

export interface DeviceCodeOauthFlowClient<
  Endpoint extends OauthLoginEndpoint,
> extends OauthFlowRefresh<Endpoint> {
  readonly kind: 'device-code';
  authorizeDevice(endpoint: Endpoint): Promise<DeviceAuthorization>;
  pollToken(endpoint: Endpoint, pending: PendingDeviceCode): Promise<TokenPoll>;
}

export interface CallbackOauthFlowClient<
  Endpoint extends OauthLoginEndpoint,
> extends OauthFlowRefresh<Endpoint> {
  readonly kind: 'callback';
  authorizeBrowser(endpoint: Endpoint): Promise<{
    authorization: BrowserAuthorization;
    pending: PendingBrowserSignIn;
  }>;
  finishSignIn(
    endpoint: Endpoint,
    pending: PendingBrowserSignIn,
    callbackUrl: string,
  ): Promise<TokenPoll>;
}

export type OauthFlowLoginClient<Endpoint extends OauthLoginEndpoint> =
  | DeviceCodeOauthFlowClient<Endpoint>
  | CallbackOauthFlowClient<Endpoint>;
