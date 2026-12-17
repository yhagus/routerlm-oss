import { Injectable } from '@nestjs/common';
import type {
  DeviceAuthorization,
  OauthLoginEndpoint,
  OauthProfile,
  PendingDeviceCode,
  TokenPoll,
  TokenRefresh,
  TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import { OauthLoginError } from '@/upstream/models/oauth-device-grant';
import type { BrowserAuthorization, PendingBrowserSignIn } from '@/upstream/models/google-ai-plan';
import { FreePiLoginClient } from './freepi-login-client';
import { GoogleAiPlanLoginClient } from './google-ai-plan-login-client';
import { KimiCodeLoginClient } from './kimi-code-login-client';
import type { OauthFlowLoginClient } from './oauth-flow-login-client';
import { OpenAiCodexLoginClient } from './openai-codex-login-client';
import { PerchLoginClient } from './perch-login-client';

type OauthLoginFlow = OauthLoginEndpoint['flow'];
type EndpointOf<Flow extends OauthLoginFlow> = Extract<OauthLoginEndpoint, { flow: Flow }>;
type FlowLoginClients = { [Flow in OauthLoginFlow]: OauthFlowLoginClient<EndpointOf<Flow>> };

export interface BrowserSignIn {
  authorization: BrowserAuthorization;
  pending: PendingBrowserSignIn;
}

@Injectable()
export class OauthLoginClient {
  private readonly flowClients: FlowLoginClients;

  constructor(
    private readonly kimiCode: KimiCodeLoginClient,
    openAiCodex: OpenAiCodexLoginClient,
    private readonly freePi: FreePiLoginClient,
    private readonly googleAiPlan: GoogleAiPlanLoginClient,
    private readonly perch: PerchLoginClient,
  ) {
    this.flowClients = {
      'kimi-code': kimiCode,
      'openai-codex': openAiCodex,
      freepi: freePi,
      'google-ai-plan': googleAiPlan,
      perch,
    };
  }

  authorizeDevice(endpoint: OauthLoginEndpoint): Promise<DeviceAuthorization> {
    const client = this.clientOf(endpoint);
    if (client.kind !== 'device-code') {
      return Promise.reject(new OauthLoginError('This Provider signs in through the browser'));
    }
    return client.authorizeDevice(endpoint);
  }

  pollToken(endpoint: OauthLoginEndpoint, pending: PendingDeviceCode): Promise<TokenPoll> {
    const client = this.clientOf(endpoint);
    if (client.kind !== 'device-code') {
      return Promise.reject(new OauthLoginError('This Provider signs in through the browser'));
    }
    return client.pollToken(endpoint, pending);
  }

  authorizeBrowser(endpoint: OauthLoginEndpoint): Promise<BrowserSignIn> {
    const client = this.clientOf(endpoint);
    if (client.kind !== 'callback') {
      return Promise.reject(new OauthLoginError('This Provider signs in with a device code'));
    }
    return client.authorizeBrowser(endpoint);
  }

  finishSignIn(
    endpoint: OauthLoginEndpoint,
    pending: PendingBrowserSignIn,
    callbackUrl: string,
  ): Promise<TokenPoll> {
    const client = this.clientOf(endpoint);
    if (client.kind !== 'callback') {
      return Promise.reject(new OauthLoginError('This Provider signs in with a device code'));
    }
    if ((endpoint.flow === 'openai-codex') !== 'issuer' in pending) {
      throw new OauthLoginError('The sign-in provider changed');
    }
    return client.finishSignIn(endpoint, pending, callbackUrl);
  }

  refreshTokens(endpoint: OauthLoginEndpoint, input: TokenRefreshInput): Promise<TokenRefresh> {
    return this.clientOf(endpoint).refreshTokens(endpoint, input);
  }

  readKimiCodeProfile(baseUrl: string, accessToken: string): Promise<OauthProfile | null> {
    return this.kimiCode.readProfile(baseUrl, accessToken);
  }

  readFreePiProfile(authHost: string, accessToken: string): Promise<OauthProfile | null> {
    return this.freePi.readProfile(authHost, accessToken);
  }

  private clientOf<Flow extends OauthLoginFlow>(
    endpoint: EndpointOf<Flow>,
  ): OauthFlowLoginClient<EndpointOf<Flow>> {
    return this.flowClients[endpoint.flow];
  }
}
