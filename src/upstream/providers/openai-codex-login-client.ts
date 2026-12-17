import { JwtVerifier } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { HttpClient, HttpClientError, InjectHttpClient } from '@nestjs/http-client';
import { z } from 'zod';
import { chatGptHosts } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { withoutTrailingSlash } from '@/libs/models/url';
import {
  pkceChallengeOf,
  randomToken,
  type PendingBrowserSignIn,
} from '@/upstream/models/google-ai-plan';
import {
  type OauthLoginEndpoint,
  OauthLoginError,
  type TokenPoll,
  type TokenRefresh,
  type TokenRefreshInput,
} from '@/upstream/models/oauth-device-grant';
import { codexAccountOf, secondsUntilExpiryOf } from '@/upstream/models/openai-codex-tokens';
import type { CallbackOauthFlowClient } from './oauth-flow-login-client';
import { OAUTH_LOGIN_HTTP_CLIENT } from './oauth-login-http';

type Endpoint = Extract<OauthLoginEndpoint, { flow: 'openai-codex' }>;
const RESOURCE = 'https://api.openai.com/v1';
const DYNAMIC_CLIENT = 'dynamic_agent_client';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
});
const refusal = z.object({
  error: z.union([z.string(), z.object({ code: z.string() }).transform((value) => value.code)]),
});
const refusedErrors = new Set([
  'invalid_grant',
  'invalid_client',
  'refresh_token_reused',
  'refresh_token_expired',
  'refresh_token_invalidated',
]);

@Injectable()
export class OpenAiCodexLoginClient implements CallbackOauthFlowClient<Endpoint> {
  readonly kind = 'callback';

  constructor(
    @InjectHttpClient(OAUTH_LOGIN_HTTP_CLIENT) private readonly http: HttpClient,
    @InjectDrizzle() private readonly db: Database,
  ) {}

  async authorizeBrowser({ issuer, registration, redirectUri }: Endpoint) {
    if (!redirectUri) throw new OauthLoginError('Missing ChatGPT callback listener');
    const runtime = 'routerlm';
    const [host] = await this.db
      .insert(chatGptHosts)
      .values({ runtime })
      .onConflictDoUpdate({ target: chatGptHosts.runtime, set: { runtime } })
      .returning();
    const pending = {
      redirectUri,
      issuer,
      state: randomToken(),
      nonce: randomToken(),
      verifier: randomToken(),
      clientId: registration?.clientId,
      subject: registration?.subject,
    };
    const params = new URLSearchParams({
      client_id: registration?.clientId ?? DYNAMIC_CLIENT,
      ...(!registration && { agent_name_hint: 'RouterLM' }),
      ext_agent_host_id: 'urn:uuid:' + host.hostId,
      response_type: 'code',
      redirect_uri: redirectUri,
      resource: RESOURCE,
      scope: 'openid profile email offline_access resource.invoke ' + PLAN_SCOPE,
      state: pending.state,
      nonce: pending.nonce,
      code_challenge_method: 'S256',
      code_challenge: pkceChallengeOf(pending.verifier),
    });
    return {
      pending,
      authorization: {
        authorizationUrl:
          withoutTrailingSlash(issuer) + '/api/accounts/authorize?' + params.toString(),
        expiresInSeconds: 600,
      },
    };
  }

  async finishSignIn(
    { issuer }: Endpoint,
    pending: PendingBrowserSignIn,
    callbackUrl: string,
  ): Promise<TokenPoll> {
    const url = URL.parse(callbackUrl);
    if (
      !url ||
      !('issuer' in pending) ||
      url.origin + url.pathname !== pending.redirectUri ||
      url.username ||
      url.password ||
      url.hash ||
      issuer !== pending.issuer ||
      url.searchParams.get('state') !== pending.state
    ) {
      throw new OauthLoginError('The ChatGPT callback does not match this sign-in');
    }
    const params = url.searchParams;
    const clientId = params.get('client_id') ?? pending.clientId;
    const code = params.get('code');
    if (
      params.has('error') ||
      !code ||
      !clientId ||
      clientId === DYNAMIC_CLIENT ||
      (pending.clientId && clientId !== pending.clientId)
    )
      return { kind: 'denied' };
    const result = await this.exchange(issuer, {
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: pending.verifier,
      redirect_uri: pending.redirectUri,
    });
    if (result.kind !== 'success') return { kind: 'denied' };
    const { data, expiresInSeconds } = result;
    if (!data.scope?.split(' ').includes(PLAN_SCOPE) || !data.refresh_token || !data.id_token)
      return { kind: 'denied' };
    const claims = await this.verifyIdentity(issuer, clientId, data.id_token);
    if (
      !claims?.sub ||
      claims.nonce !== pending.nonce ||
      (pending.subject && pending.subject !== claims.sub)
    )
      return { kind: 'denied' };
    const codexAccount = codexAccountOf(data.id_token);
    if (!codexAccount) return { kind: 'denied' };
    return {
      kind: 'granted',
      tokens: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresInSeconds,
        registration: { issuer, clientId, subject: claims.sub, scope: data.scope },
        codexAccount,
      },
    };
  }

  async refreshTokens(
    { issuer, registration }: Endpoint,
    { refreshToken }: TokenRefreshInput,
  ): Promise<TokenRefresh> {
    if (!registration || registration.issuer !== issuer)
      return { kind: 'refused', reason: 'ChatGPT registration required' };
    const result = await this.exchange(issuer, {
      grant_type: 'refresh_token',
      client_id: registration.clientId,
      refresh_token: refreshToken,
    });
    if (result.kind !== 'success') return result;
    const { data, expiresInSeconds } = result;
    const scope = data.scope ?? registration.scope;
    if (!scope.split(' ').includes(PLAN_SCOPE))
      return { kind: 'refused', reason: 'ChatGPT plan permission revoked' };
    if (data.id_token) {
      const claims = await this.verifyIdentity(issuer, registration.clientId, data.id_token);
      if (claims?.sub !== registration.subject)
        return { kind: 'refused', reason: 'ChatGPT identity could not be verified' };
    }
    const account = data.id_token ? codexAccountOf(data.id_token) : null;
    return {
      kind: 'refreshed',
      tokens: {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? refreshToken,
        expiresInSeconds,
        registration: { ...registration, scope },
        ...(account && { codexAccount: account }),
      },
    };
  }

  private async verifyIdentity(issuer: string, audience: string, token: string) {
    const verifier = new JwtVerifier({
      issuer,
      audience,
      jwks: withoutTrailingSlash(issuer) + '/.well-known/jwks.json',
      algorithms: ['RS256'],
    });
    try {
      const claims = await verifier.verify(token);
      return typeof claims.exp === 'number' && claims.exp > Date.now() / 1000 ? claims : null;
    } catch {
      return null;
    }
  }

  private async exchange(issuer: string, params: Record<string, string>) {
    try {
      const answer = await this.http.post(
        withoutTrailingSlash(issuer) + '/api/accounts/oauth/token',
        {
          headers: { 'user-agent': 'RouterLM', accept: 'application/json' },
          body: new URLSearchParams({ ...params, resource: RESOURCE }),
          throwOnHttpError: false,
        },
      );
      const parsed = tokenSchema.safeParse(answer.data);
      if (answer.ok && parsed.success) {
        const data = parsed.data;
        const expiresInSeconds =
          data.expires_in ?? secondsUntilExpiryOf(data.access_token, new Date());
        if (expiresInSeconds && expiresInSeconds > 0)
          return { kind: 'success', data, expiresInSeconds } as const;
      }
      const error = refusal.safeParse(answer.data).data?.error;
      const reason = 'HTTP ' + answer.status;
      if (answer.status === 401 || (error && refusedErrors.has(error)))
        return { kind: 'refused', reason } as const;
      return { kind: 'unanswered', reason } as const;
    } catch (error) {
      if (!(error instanceof HttpClientError)) throw error;
      return { kind: 'unanswered', reason: 'ChatGPT token endpoint unavailable' } as const;
    }
  }
}
