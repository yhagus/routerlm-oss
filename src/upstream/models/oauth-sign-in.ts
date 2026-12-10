import { ServiceUnavailableException } from '@nestjs/common';
import type { ProviderAccount } from './provider-account';

export function signInNeedsRedis(cause: unknown): ServiceUnavailableException {
  return new ServiceUnavailableException('Sign-in needs Redis, which is unreachable', { cause });
}

export type OauthSignInPending =
  | {
      status: 'pending';
      flow: 'device-code';
      userCode: string;
      verificationUri: string;
      verificationUriComplete: string | null;
      expiresAt: Date;
    }
  | {
      status: 'pending';
      flow: 'callback';
      verificationUri: string;
      expiresAt: Date;
    };

export type OauthSignIn = { id: string } & (
  | OauthSignInPending
  | { status: 'completed'; providerAccount: ProviderAccount }
  | { status: 'denied' }
  | { status: 'expired' }
);
