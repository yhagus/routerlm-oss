import { HttpStatus, Injectable } from '@nestjs/common';
import {
  HttpClientError,
  type HttpClient,
  type HttpResponse,
  InjectHttpClient,
} from '@nestjs/http-client';
import { z } from 'zod';
import { withoutTrailingSlash } from '@/libs/models/url';
import {
  type DeviceAuthorization,
  type OauthLoginEndpoint,
  OauthLoginError,
  type OauthProfile,
  type PendingDeviceCode,
  type TokenPoll,
  type TokenRefresh,
  type TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import type { OauthTokens } from '@/upstream/models/provider-account';
import type { DeviceCodeOauthFlowClient } from './oauth-flow-login-client';
import { OAUTH_LOGIN_HTTP_CLIENT } from './oauth-login-http';

type FreePiEndpoint = Extract<OauthLoginEndpoint, { flow: 'freepi' }>;

const CONNECT_START_PATH = '/auth/connect/start';
const CONNECT_POLL_PATH = '/auth/connect/poll';
const ME_PATH = '/me';

const DEFAULT_POLL_INTERVAL_SECONDS = 5;
const TOKEN_LIFETIME_SECONDS = 90 * 24 * 60 * 60;
const DEVICE_CODE_SEPARATOR = ':';
export const NO_REFRESH_TOKEN = 'free-pi-issues-no-refresh-token';

const webLinkSchema = z.url({ protocol: /^https?$/ });

const connectStartSchema = z.object({
  session_id: z.string().uuid(),
  poll_secret: z.string().min(1),
  confirm_code: z.string().min(1),
  connect_url: webLinkSchema,
  expires_in: z.number().positive(),
  interval: z.number().positive().default(DEFAULT_POLL_INTERVAL_SECONDS),
});

const grantedTokenSchema = z.object({ token: z.string().min(1) });

const pendingSchema = z.object({
  status: z.literal('pending'),
  retry_after: z.number().nonnegative().optional(),
});

const refusalSchema = z.object({ code: z.string().min(1) });

const meSchema = z.object({
  handle: z.string().nullish(),
});

function unpack(deviceCode: string): { sessionId: string; pollSecret: string } | null {
  const separatorAt = deviceCode.indexOf(DEVICE_CODE_SEPARATOR);
  if (separatorAt <= 0) return null;
  const sessionId = deviceCode.slice(0, separatorAt);
  const pollSecret = deviceCode.slice(separatorAt + DEVICE_CODE_SEPARATOR.length);
  return sessionId === '' || pollSecret === '' ? null : { sessionId, pollSecret };
}

function tokenLifetimeSeconds(token: string): number {
  const claimsText = token.split('.')[1];
  if (claimsText === undefined) return TOKEN_LIFETIME_SECONDS;
  try {
    const claims: { exp?: unknown; iat?: unknown } = JSON.parse(
      Buffer.from(claimsText, 'base64url').toString('utf8'),
    );
    if (
      typeof claims.exp === 'number' &&
      typeof claims.iat === 'number' &&
      claims.exp > claims.iat
    ) {
      return Math.round(claims.exp - claims.iat);
    }
  } catch {
    return TOKEN_LIFETIME_SECONDS;
  }
  return TOKEN_LIFETIME_SECONDS;
}

@Injectable()
export class FreePiLoginClient implements DeviceCodeOauthFlowClient<FreePiEndpoint> {
  readonly kind = 'device-code';
  constructor(@InjectHttpClient(OAUTH_LOGIN_HTTP_CLIENT) private readonly http: HttpClient) {}

  async authorizeDevice(endpoint: FreePiEndpoint): Promise<DeviceAuthorization> {
    let answer: HttpResponse;
    try {
      answer = await this.postJson(endpoint, CONNECT_START_PATH, {
        consent_version: endpoint.consentVersion,
      });
    } catch (error) {
      if (error instanceof HttpClientError) {
        throw new OauthLoginError(`The auth host could not be reached: ${error.message}`, {
          cause: error,
        });
      }
      throw error;
    }
    const parsed = connectStartSchema.safeParse(answer.data);
    if (!answer.ok || !parsed.success) {
      throw new OauthLoginError(`The auth host did not start a sign-in (HTTP ${answer.status})`, {
        cause: parsed.error,
      });
    }
    return {
      deviceCode: `${parsed.data.session_id}${DEVICE_CODE_SEPARATOR}${parsed.data.poll_secret}`,
      userCode: parsed.data.confirm_code,
      verificationUri: parsed.data.connect_url,
      verificationUriComplete: null,
      expiresInSeconds: parsed.data.expires_in,
      pollIntervalSeconds: parsed.data.interval,
    };
  }

  async pollToken(endpoint: FreePiEndpoint, pending: PendingDeviceCode): Promise<TokenPoll> {
    const secrets = unpack(pending.deviceCode);
    if (secrets === null) {
      return { kind: 'unanswered', reason: 'the sign-in holds no FreePi session to poll' };
    }
    let answer: HttpResponse;
    try {
      answer = await this.postJson(endpoint, CONNECT_POLL_PATH, {
        session_id: secrets.sessionId,
        poll_secret: secrets.pollSecret,
      });
    } catch (error) {
      if (error instanceof HttpClientError) {
        return { kind: 'unanswered', reason: error.message };
      }
      throw error;
    }
    const granted = grantedTokenSchema.safeParse(answer.data);
    if (answer.ok && granted.success) {
      const tokens: OauthTokens = {
        accessToken: granted.data.token,
        refreshToken: NO_REFRESH_TOKEN,
        expiresInSeconds: tokenLifetimeSeconds(granted.data.token),
      };
      return { kind: 'granted', tokens };
    }
    const pendingAnswer = pendingSchema.safeParse(answer.data);
    if (answer.ok && pendingAnswer.success) {
      return pendingAnswer.data.retry_after !== undefined && pendingAnswer.data.retry_after > 0
        ? { kind: 'slow-down' }
        : { kind: 'pending' };
    }
    const refusal = refusalSchema.safeParse(answer.data).data?.code;
    if (answer.status === HttpStatus.GONE && refusal === 'expired') {
      return { kind: 'expired' };
    }
    if (refusal === 'denied' || refusal === 'already_used' || refusal === 'consent_required') {
      return { kind: 'denied' };
    }
    return { kind: 'unanswered', reason: `HTTP ${answer.status}` };
  }

  async refreshTokens(_endpoint: FreePiEndpoint, _input: TokenRefreshInput): Promise<TokenRefresh> {
    return { kind: 'refused', reason: 'FreePi issues no refresh token' };
  }

  async readProfile(authHost: string, accessToken: string): Promise<OauthProfile | null> {
    try {
      const response = await this.http.get(`${withoutTrailingSlash(authHost)}${ME_PATH}`, {
        headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      });
      const me = meSchema.safeParse(response.data);
      if (!me.success) {
        return null;
      }
      return { nickname: me.data.handle ?? null, email: null, levelName: null };
    } catch (error) {
      if (error instanceof HttpClientError) {
        return null;
      }
      throw error;
    }
  }

  private postJson(
    { authHost }: FreePiEndpoint,
    path: string,
    body: Record<string, string>,
  ): Promise<HttpResponse> {
    return this.http.post(`${withoutTrailingSlash(authHost)}${path}`, {
      headers: { accept: 'application/json' },
      json: body,
      throwOnHttpError: false,
      retry: false,
    });
  }
}
