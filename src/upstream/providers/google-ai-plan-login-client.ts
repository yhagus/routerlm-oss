import { Injectable } from '@nestjs/common';
import { HttpStatus } from '@nestjs/common';
import {
  HttpClient,
  HttpClientError,
  type HttpResponse,
  InjectHttpClient,
} from '@nestjs/http-client';
import { z } from 'zod';
import {
  authorizationUrlOf,
  base64Url,
  callbackCodeOf,
  createDpopKey,
  createDpopProof,
  googleAiPlanAuth,
  randomToken,
} from '@/upstream/models/google-ai-plan';
import type {
  OauthLoginEndpoint,
  TokenPoll,
  TokenRefresh,
  TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import type { DpopCredential, EcPrivateJwk } from '@/upstream/models/google-ai-plan';
import type { OauthTokens } from '@/upstream/models/provider-account';
import type { CallbackOauthFlowClient } from './oauth-flow-login-client';
import { OAUTH_LOGIN_HTTP_CLIENT, REFRESH_RETRY } from './oauth-login-http';

type GoogleAiPlanEndpoint = Extract<OauthLoginEndpoint, { flow: 'google-ai-plan' }>;

const GRANT_CODE = 'authorization_code';
const GRANT_REFRESH = 'refresh_token';
const DEFAULT_EXPIRES_IN_SECONDS = 3599;
const REFUSED_REFRESH_ERRORS = new Set(['invalid_grant', 'unauthorized_client']);
const NONCE_ERROR = 'use_dpop_nonce';
const PROOF_ERROR = 'invalid_dpop_proof';

const tokenAnswerSchema = z.object({
  access_token: z.string().min(1).optional(),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
  id_token: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

type TokenAnswer = z.infer<typeof tokenAnswerSchema>;

const idTokenClaimsSchema = z.object({
  iss: z.string(),
  aud: z.string(),
  exp: z.number(),
  nonce: z.string().optional(),
});

@Injectable()
export class GoogleAiPlanLoginClient implements CallbackOauthFlowClient<GoogleAiPlanEndpoint> {
  readonly kind = 'callback';

  constructor(@InjectHttpClient(OAUTH_LOGIN_HTTP_CLIENT) private readonly http: HttpClient) {}

  async authorizeBrowser(endpoint: GoogleAiPlanEndpoint) {
    const pending = {
      state: randomToken(),
      verifier: randomToken(),
      nonce: randomToken(),
      dpop: { key: await createDpopKey() },
    };
    return {
      authorization: {
        authorizationUrl: authorizationUrlOf(
          endpoint.clientId,
          googleAiPlanAuth.loopbackRedirectUri,
          pending,
        ),
        expiresInSeconds: googleAiPlanAuth.callbackLifetimeSeconds,
      },
      pending,
    };
  }

  async finishSignIn(
    endpoint: GoogleAiPlanEndpoint,
    pending: { state: string; verifier: string; nonce: string; dpop: DpopCredential },
    callbackUrl: string,
  ): Promise<TokenPoll> {
    const code = callbackCodeOf(callbackUrl, pending.state);
    const answer = await this.postToken(
      endpoint,
      {
        grant_type: GRANT_CODE,
        code,
        code_verifier: pending.verifier,
        redirect_uri: googleAiPlanAuth.loopbackRedirectUri,
      },
      await createDpopProof(pending.dpop.key, {
        jti: base64Url(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))),
        ),
      }),
    );
    if (answer.unreachable !== undefined) {
      return { kind: 'unanswered', reason: answer.unreachable };
    }
    if (answer.status !== HttpStatus.OK || answer.body.error !== undefined) {
      return answer.body.error === 'access_denied'
        ? { kind: 'denied' }
        : { kind: 'unanswered', reason: `HTTP ${answer.status} ${answer.body.error ?? ''}`.trim() };
    }
    if (!(answer.body.scope ?? '').split(' ').includes(googleAiPlanAuth.quotaScope)) {
      return { kind: 'denied' };
    }
    if (!this.idTokenBelongsTo(answer.body.id_token, pending.nonce, endpoint.clientId)) {
      return { kind: 'denied' };
    }
    const tokens = tokensOf(answer.body, { key: pending.dpop.key });
    return tokens === null ? { kind: 'denied' } : { kind: 'granted', tokens };
  }

  async refreshTokens(
    endpoint: GoogleAiPlanEndpoint,
    { refreshToken, dpop }: TokenRefreshInput,
  ): Promise<TokenRefresh> {
    if (dpop === undefined) {
      return { kind: 'refused', reason: 'the sign-in kept no DPoP key' };
    }
    const proof: { nonce?: string; iat?: number } = {};
    if (dpop.nonce !== undefined) {
      proof.nonce = dpop.nonce;
    }
    let answer = await this.postRefresh(endpoint, refreshToken, dpop.key, proof);
    for (let retry = 0; retry < 2; retry++) {
      if (answer.unreachable !== undefined) {
        break;
      }
      if (answer.body.error === NONCE_ERROR && answer.nonce !== undefined) {
        proof.nonce = answer.nonce;
      } else if (
        answer.body.error === PROOF_ERROR &&
        proof.iat === undefined &&
        answer.serverTime !== undefined
      ) {
        proof.iat = answer.serverTime;
      } else {
        break;
      }
      answer = await this.postRefresh(endpoint, refreshToken, dpop.key, proof);
    }
    if (answer.unreachable !== undefined) {
      return { kind: 'unanswered', reason: answer.unreachable };
    }
    if (answer.status !== HttpStatus.OK || answer.body.error !== undefined) {
      const error = answer.body.error;
      const refused =
        answer.status === HttpStatus.UNAUTHORIZED ||
        (error !== undefined && REFUSED_REFRESH_ERRORS.has(error));
      const reason =
        error === undefined ? `HTTP ${answer.status}` : `HTTP ${answer.status}, ${error}`;
      return { kind: refused ? 'refused' : 'unanswered', reason };
    }
    const nonce = answer.nonce ?? proof.nonce;
    const tokens = tokensOf(answer.body, {
      key: dpop.key,
      ...(nonce === undefined ? {} : { nonce }),
    });
    return tokens === null
      ? { kind: 'unanswered', reason: 'no access token' }
      : { kind: 'refreshed', tokens };
  }

  private async postRefresh(
    endpoint: GoogleAiPlanEndpoint,
    refreshToken: string,
    key: EcPrivateJwk,
    claims: { nonce?: string; iat?: number },
  ) {
    return this.postToken(
      endpoint,
      { grant_type: GRANT_REFRESH, refresh_token: refreshToken },
      await createDpopProof(key, { jti: randomToken(24), ...claims }),
    );
  }

  private async postToken(
    endpoint: GoogleAiPlanEndpoint,
    params: Record<string, string>,
    proof: string,
  ): Promise<{
    status: number;
    body: TokenAnswer;
    nonce?: string;
    serverTime?: number;
    unreachable?: string;
  }> {
    let answer: HttpResponse;
    try {
      answer = await this.http.post(googleAiPlanAuth.tokenUrl, {
        headers: { accept: 'application/json', DPoP: proof },
        body: new URLSearchParams({
          ...params,
          client_id: endpoint.clientId,
          client_secret: endpoint.clientSecret,
        }),
        throwOnHttpError: false,
        retry: REFRESH_RETRY,
      });
    } catch (error) {
      if (error instanceof HttpClientError) {
        return { status: 0, body: {}, unreachable: error.message };
      }
      throw error;
    }
    const body = tokenAnswerSchema.safeParse(answer.data).data ?? {};
    const nonce = answer.headers.get('dpop-nonce') ?? undefined;
    const serverTime = serverTimeOf(answer.headers.get('date'));
    return {
      status: answer.status,
      body,
      ...(nonce !== undefined && { nonce }),
      ...(serverTime !== undefined && { serverTime }),
    };
  }

  private idTokenBelongsTo(idToken: string | undefined, nonce: string, clientId: string): boolean {
    if (idToken === undefined) {
      return false;
    }
    const claims = claimsOf(idToken);
    if (claims === null) {
      return false;
    }
    const issuerOk =
      claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
    return (
      issuerOk &&
      claims.aud === clientId &&
      claims.nonce === nonce &&
      claims.exp * 1000 > Date.now()
    );
  }
}

function tokensOf(body: TokenAnswer, dpop: DpopCredential): OauthTokens | null {
  if (body.access_token === undefined || body.refresh_token === undefined) {
    return null;
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresInSeconds: body.expires_in ?? DEFAULT_EXPIRES_IN_SECONDS,
    dpop,
  };
}

function claimsOf(idToken: string): z.infer<typeof idTokenClaimsSchema> | null {
  const [, payload] = idToken.split('.');
  if (payload === undefined) {
    return null;
  }
  try {
    return idTokenClaimsSchema.parse(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    );
  } catch {
    return null;
  }
}

function serverTimeOf(date: string | undefined | null): number | undefined {
  if (date === undefined || date === null) {
    return undefined;
  }
  const parsed = Date.parse(date);
  return Number.isNaN(parsed) ? undefined : Math.floor(parsed / 1000);
}
