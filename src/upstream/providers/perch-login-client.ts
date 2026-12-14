import { Injectable } from '@nestjs/common';
import {
  HttpClient,
  HttpClientError,
  type HttpResponse,
  InjectHttpClient,
} from '@nestjs/http-client';
import { z } from 'zod';
import { withoutTrailingSlash } from '@/libs/models/url';
import {
  type OauthLoginEndpoint,
  OauthLoginError,
  type OauthProfile,
  type TokenPoll,
  type TokenRefresh,
  type TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import type { OauthTokens } from '@/upstream/models/provider-account';
import type { CallbackOauthFlowClient } from './oauth-flow-login-client';
import { OAUTH_LOGIN_HTTP_CLIENT, REFRESH_RETRY } from './oauth-login-http';

type PerchEndpoint = Extract<OauthLoginEndpoint, { flow: 'perch' }>;

const CONFIG_PATH = '/api/perch-terminal/cli-auth/config';
const REFRESH_PATH = '/auth/v1/token';
const DEFAULT_EXPIRES_IN_SECONDS = 3599;
const REFUSED_REFRESH_ERRORS = new Set(['invalid_grant', 'refresh_token_not_found']);

const configSchema = z.object({
  ok: z.boolean().optional(),
  supabaseUrl: z.string().min(1),
  supabaseAnonKey: z.string().min(1),
});

const sessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive().optional(),
  expires_at: z.number().optional(),
});

const tokenAnswerSchema = z.object({
  access_token: z.string().min(1).optional(),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
  expires_at: z.number().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

type TokenAnswer = z.infer<typeof tokenAnswerSchema>;

function tokensOf(answer: TokenAnswer): OauthTokens {
  return {
    accessToken: answer.access_token ?? '',
    refreshToken: answer.refresh_token ?? '',
    expiresInSeconds: answer.expires_in ?? DEFAULT_EXPIRES_IN_SECONDS,
  };
}

@Injectable()
export class PerchLoginClient implements CallbackOauthFlowClient<PerchEndpoint> {
  readonly kind = 'callback';

  constructor(@InjectHttpClient(OAUTH_LOGIN_HTTP_CLIENT) private readonly http: HttpClient) {}

  authorizeBrowser(endpoint: PerchEndpoint): Promise<{
    authorization: never;
    pending: never;
  }> {
    return Promise.reject(
      new OauthLoginError('Perch sign-in is not available in RouterLM yet', { cause: endpoint }),
    );
  }

  finishSignIn(): Promise<TokenPoll> {
    return Promise.reject(new OauthLoginError('Perch sign-in is not available in RouterLM yet'));
  }

  async refreshTokens(
    endpoint: PerchEndpoint,
    { refreshToken }: TokenRefreshInput,
  ): Promise<TokenRefresh> {
    const config = await this.configOf(endpoint);
    if (config === null) {
      return { kind: 'unanswered', reason: 'Perch did not answer its auth config' };
    }
    const url = `${withoutTrailingSlash(config.supabaseUrl)}${REFRESH_PATH}`;
    let answer: HttpResponse;
    try {
      answer = await this.http.post<HttpResponse>(url, {
        query: { grant_type: 'refresh_token' },
        headers: {
          apikey: config.supabaseAnonKey,
          authorization: `Bearer ${config.supabaseAnonKey}`,
        },
        json: { refresh_token: refreshToken },
        retry: REFRESH_RETRY,
        throwOnHttpError: false,
      });
    } catch (error) {
      if (error instanceof HttpClientError) {
        return { kind: 'unanswered', reason: error.message };
      }
      throw error;
    }
    const parsed = tokenAnswerSchema.safeParse(answer.data);
    const error = parsed.success ? parsed.data.error : undefined;
    if (
      error !== undefined &&
      (answer.ok || answer.status === 400 || answer.status === 401) &&
      REFUSED_REFRESH_ERRORS.has(error)
    ) {
      return { kind: 'refused', reason: error };
    }
    if (!answer.ok || !parsed.success || error !== undefined) {
      return {
        kind: 'unanswered',
        reason: error ?? `Perch answered HTTP ${answer.status} to a refresh`,
      };
    }
    const session = sessionSchema.safeParse(answer.data);
    if (!session.success) {
      return { kind: 'unanswered', reason: 'Perch answered a refresh with no session' };
    }
    return { kind: 'refreshed', tokens: tokensOf(session.data) };
  }

  profileOf(): Promise<OauthProfile> {
    return Promise.resolve({ nickname: null, email: null, levelName: null });
  }

  private async configOf(endpoint: PerchEndpoint): Promise<z.infer<typeof configSchema> | null> {
    const url = `${withoutTrailingSlash(endpoint.appUrl)}${CONFIG_PATH}`;
    try {
      const answer = await this.http.get<HttpResponse>(url, {
        headers: { accept: 'application/json' },
        throwOnHttpError: false,
      });
      const parsed = configSchema.safeParse(answer.data);
      return answer.ok && parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
