import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALLBACK_PATH = '/oauth2callback';
const QUOTA_SCOPE = 'https://www.googleapis.com/auth/generative-language.peruserquota';
const SCOPES = `openid email profile ${QUOTA_SCOPE}`;
const LOOPBACK_REDIRECT_URI = 'http://127.0.0.1:1456/oauth2callback';
const CALLBACK_LIFETIME_SECONDS = 600;

export const googleAiPlanAuth = {
  authorizeUrl: AUTHORIZE_URL,
  tokenUrl: TOKEN_URL,
  callbackPath: CALLBACK_PATH,
  quotaScope: QUOTA_SCOPE,
  scopes: SCOPES,
  loopbackRedirectUri: LOOPBACK_REDIRECT_URI,
  callbackLifetimeSeconds: CALLBACK_LIFETIME_SECONDS,
} as const;

export interface EcPrivateJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  d: string;
}

export interface DpopCredential {
  key: EcPrivateJwk;
  nonce?: string;
}

export interface BrowserAuthorization {
  authorizationUrl: string;
  expiresInSeconds: number;
}

export type PendingBrowserSignIn = z.infer<typeof pendingBrowserSignInSchema>;

const browserProof = z.object({
  state: z.string().min(1),
  verifier: z.string().min(1),
  nonce: z.string().min(1),
});

export const pendingBrowserSignInSchema = z.union([
  browserProof.extend({
    redirectUri: z.string(),
    issuer: z.string(),
    clientId: z.string().optional(),
    subject: z.string().optional(),
  }),
  browserProof.extend({
    dpop: z.object({
      key: z.object({
        kty: z.string().min(1),
        crv: z.string().min(1),
        x: z.string().min(1),
        y: z.string().min(1),
        d: z.string().min(1),
      }),
      nonce: z.string().min(1).optional(),
    }),
  }),
]);

export function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

export function pkceChallengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function randomToken(byteLength = 32): string {
  return base64Url(randomBytes(byteLength));
}

export async function createDpopKey(): Promise<EcPrivateJwk> {
  const { privateKey } = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign'],
  );
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
  if (!kty || !crv || !x || !y || !d) {
    throw new Error('The DPoP key could not be exported');
  }
  return { kty, crv, x, y, d };
}

export async function createDpopProof(
  key: EcPrivateJwk,
  claims: { jti: string; nonce?: string; iat?: number },
): Promise<string> {
  const header = {
    typ: 'dpop+jwt',
    alg: 'ES256',
    jwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y },
  };
  const payload = {
    ...(claims.nonce === undefined ? {} : { nonce: claims.nonce }),
    htm: 'POST',
    htu: TOKEN_URL,
    iat: claims.iat ?? Math.floor(Date.now() / 1000),
    jti: claims.jti,
  };
  const encoder = new TextEncoder();
  const input = `${base64Url(encoder.encode(JSON.stringify(header)))}.${base64Url(encoder.encode(JSON.stringify(payload)))}`;
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    key,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign({ name: 'ECDSA' }, signingKey, encoder.encode(input));
  return `${input}.${base64Url(new Uint8Array(signature))}`;
}

export function authorizationUrlOf(
  clientId: string,
  redirectUri: string,
  pending: Extract<PendingBrowserSignIn, { dpop: DpopCredential }>,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES,
    code_challenge: pkceChallengeOf(pending.verifier),
    code_challenge_method: 'S256',
    state: pending.state,
    nonce: pending.nonce,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export function callbackCodeOf(callbackUrl: string, state: string): string {
  let url: URL;
  try {
    url = new URL(callbackUrl.trim());
  } catch {
    throw new Error('Paste the address the browser stopped on, starting with http://127.0.0.1');
  }
  const answered = url.searchParams.get('state');
  if (answered !== state) {
    throw new Error('That address belongs to another sign-in; start again');
  }
  const error = url.searchParams.get('error');
  if (error === 'access_denied') {
    throw new Error('The sign-in was canceled');
  }
  if (error !== null) {
    throw new Error(`Google refused the sign-in: ${error}`);
  }
  const code = url.searchParams.get('code');
  if (code === null) {
    throw new Error('That address carries no authorization code');
  }
  return code;
}
