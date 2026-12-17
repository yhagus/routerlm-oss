import type { OauthRegion, ProviderOauthLogin } from '@/db/schemas';
import { type DpopCredential, type EcPrivateJwk } from './google-ai-plan';
import type { CliIdentity } from './cli-identity';
import type { OauthTokens } from './provider-account';

export type ChatGptRegistration = NonNullable<
  (typeof import('@/db/schemas').providerAccounts.$inferSelect)['oauthRegistration']
>;

export type OauthLoginEndpoint =
  | { flow: 'kimi-code'; authHost: string; clientId: string; identity: CliIdentity }
  | {
      flow: 'openai-codex';
      issuer: string;
      redirectUri?: string;
      registration?: ChatGptRegistration;
    }
  | { flow: 'freepi'; authHost: string; consentVersion: string }
  | { flow: 'google-ai-plan'; clientId: string; clientSecret: string }
  | { flow: 'perch'; appUrl: string };

export function oauthLoginEndpointOf(
  oauthLogin: ProviderOauthLogin,
  region: OauthRegion | null,
  deviceId: string,
): OauthLoginEndpoint | null {
  switch (oauthLogin.flow) {
    case 'kimi-code':
      if (region === null) {
        return null;
      }
      return {
        flow: 'kimi-code',
        authHost: oauthLogin.authHosts[region],
        clientId: oauthLogin.clientId,
        identity: { cliVersion: oauthLogin.cliVersion, deviceId },
      };
    case 'openai-codex':
      return {
        flow: 'openai-codex',
        issuer: oauthLogin.issuer,
      };
    case 'freepi':
      return {
        flow: 'freepi',
        authHost: oauthLogin.authHost,
        consentVersion: oauthLogin.consentVersion,
      };
    case 'google-ai-plan':
      return {
        flow: 'google-ai-plan',
        clientId: oauthLogin.clientId,
        clientSecret: oauthLogin.clientSecret,
      };
    case 'perch':
      return { flow: 'perch', appUrl: oauthLogin.appUrl };
  }
}

export function signInNeedsRegion(oauthLogin: ProviderOauthLogin): boolean {
  return oauthLogin.flow === 'kimi-code';
}

export function oauthLoginRefreshes(endpoint: OauthLoginEndpoint): boolean {
  return endpoint.flow !== 'freepi';
}

export function signInUsesCallback(endpoint: OauthLoginEndpoint): boolean {
  return endpoint.flow === 'google-ai-plan' || endpoint.flow === 'openai-codex';
}

export class OauthLoginError extends Error {}

export interface PendingDeviceCode {
  deviceCode: string;
  userCode: string;
}

export interface DeviceAuthorization {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string | null;
  expiresInSeconds: number;
  pollIntervalSeconds: number;
}

export type TokenPoll =
  | { kind: 'granted'; tokens: OauthTokens }
  | { kind: 'pending' }
  | { kind: 'slow-down' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'unanswered'; reason: string };

export interface TokenRefreshInput {
  refreshToken: string;
  dpop?: DpopCredential;
}

export type TokenRefresh =
  | { kind: 'refreshed'; tokens: OauthTokens }
  | { kind: 'refused'; reason: string }
  | { kind: 'unanswered'; reason: string };

export interface OauthProfile {
  nickname: string | null;
  email: string | null;
  levelName: string | null;
}

export type DpopKey = EcPrivateJwk;
