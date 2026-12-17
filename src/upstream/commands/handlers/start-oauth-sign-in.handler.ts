import { randomUUID } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import {
  type OauthRegion,
  type ProviderOauthLogin,
  providerAccounts,
  providers,
} from '@/db/schemas';
import { SECOND_MS } from '@/libs/models/duration';
import { OauthSignInPolling } from '@/upstream/jobs/oauth-sign-in-polling';
import {
  type OauthLoginEndpoint,
  OauthLoginError,
  oauthLoginEndpointOf,
  signInNeedsRegion,
  signInUsesCallback,
} from '@/upstream/models/oauth-device-grant';
import type { OauthSignIn } from '@/upstream/models/oauth-sign-in';
import { providerVisibleTo } from '@/upstream/models/workspace-scope';
import { ChatGptLoopback } from '@/upstream/providers/chatgpt-loopback';
import { OauthLoginClient } from '@/upstream/providers/oauth-login-client';
import { OauthSignInStore } from '@/upstream/providers/oauth-sign-in-store';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import { StartOauthSignInCommand } from '@/upstream/commands/impl/start-oauth-sign-in.command';
import { ownedBy } from '@/libs/models/workspace-ownership';

interface SignInTarget {
  userId: string;
  providerId: string;
  region: OauthRegion | null;
  providerAccountId: string | undefined;
  deviceId: string;
  endpoint: OauthLoginEndpoint;
}

@CommandHandler(StartOauthSignInCommand)
export class StartOauthSignInHandler implements ICommandHandler<StartOauthSignInCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly loopback: ChatGptLoopback,
    private readonly oauthLoginClient: OauthLoginClient,
    private readonly signIns: OauthSignInStore,
    private readonly polling: OauthSignInPolling,
    private readonly keyCipher: ProviderKeyCipher,
  ) {}

  async execute({ newSignIn, userId }: StartOauthSignInCommand): Promise<OauthSignIn> {
    const { providerId, providerAccountId } = newSignIn;
    const oauthLogin = await this.oauthLoginOf(providerId, userId);
    if (
      oauthLogin.flow === 'google-ai-plan' &&
      (oauthLogin.clientId === '' || oauthLogin.clientSecret === '')
    ) {
      throw new ConflictException(
        "Add the Google-approved OAuth client id and secret in the Provider's settings first",
      );
    }
    const region = signInNeedsRegion(oauthLogin) ? (newSignIn.region ?? null) : null;
    const existing =
      providerAccountId === undefined
        ? undefined
        : await this.deviceIdOf(providerAccountId, providerId, userId);
    const deviceId = existing?.deviceId ?? randomUUID().replaceAll('-', '');
    const endpoint = oauthLoginEndpointOf(oauthLogin, region, deviceId);
    if (endpoint === null) {
      throw new BadRequestException('Name the region the account lives in');
    }
    if (endpoint.flow === 'openai-codex' && existing?.registration) {
      if (existing.registration.issuer !== endpoint.issuer)
        throw new ConflictException('ChatGPT issuer changed');
      endpoint.registration = existing.registration;
    }
    const target = { userId, providerId, region, providerAccountId, deviceId, endpoint };
    return signInUsesCallback(endpoint)
      ? this.startBrowserSignIn(target)
      : this.startDeviceSignIn(target);
  }

  private async startDeviceSignIn(target: SignInTarget): Promise<OauthSignIn> {
    const authorization = await this.authorizeDevice(target.endpoint);
    const signInId = randomUUID();
    const startedAt = new Date();
    const expiresAt = startedAt.getTime() + authorization.expiresInSeconds * SECOND_MS;
    await this.signIns.save(
      signInId,
      {
        userId: target.userId,
        providerId: target.providerId,
        region: target.region,
        providerAccountId: target.providerAccountId,
        deviceId: target.deviceId,
        flow: 'device-code',
        encryptedDeviceCode: this.keyCipher.encrypt(authorization.deviceCode),
        userCode: authorization.userCode,
        verificationUri: authorization.verificationUri,
        verificationUriComplete: authorization.verificationUriComplete,
        expiresAt,
        pollIntervalSeconds: authorization.pollIntervalSeconds,
        outcome: { status: 'pending' },
      },
      startedAt,
    );
    await this.polling.pollIn(signInId, authorization.pollIntervalSeconds * SECOND_MS);
    return {
      id: signInId,
      status: 'pending',
      flow: 'device-code',
      userCode: authorization.userCode,
      verificationUri: authorization.verificationUri,
      verificationUriComplete: authorization.verificationUriComplete,
      expiresAt: new Date(expiresAt),
    };
  }

  private async startBrowserSignIn(target: SignInTarget): Promise<OauthSignIn> {
    const signInId = randomUUID();
    if (target.endpoint.flow === 'openai-codex') {
      target.endpoint.redirectUri = await this.loopback.open(signInId, target.userId);
    }
    const { authorization, pending } = await this.authorizeBrowser(target.endpoint);
    const startedAt = new Date();
    const expiresAt = startedAt.getTime() + authorization.expiresInSeconds * SECOND_MS;
    await this.signIns.save(
      signInId,
      {
        userId: target.userId,
        providerId: target.providerId,
        region: target.region,
        providerAccountId: target.providerAccountId,
        deviceId: target.deviceId,
        flow: 'callback',
        encryptedCallback: this.keyCipher.encrypt(JSON.stringify(pending)),
        verificationUri: authorization.authorizationUrl,
        verificationUriComplete: null,
        expiresAt,
        pollIntervalSeconds: 1,
        outcome: { status: 'pending' },
      },
      startedAt,
    );
    return {
      id: signInId,
      status: 'pending',
      flow: 'callback',
      verificationUri: authorization.authorizationUrl,
      expiresAt: new Date(expiresAt),
    };
  }

  private async oauthLoginOf(providerId: string, userId: string): Promise<ProviderOauthLogin> {
    const [provider] = await this.db
      .select({ name: providers.name, oauthLogin: providers.oauthLogin })
      .from(providers)
      .where(and(eq(providers.id, providerId), providerVisibleTo(userId)));
    if (!provider) {
      throw new NotFoundException('Provider not found');
    }
    if (provider.oauthLogin === null) {
      throw new ConflictException(`${provider.name} offers no OAuth Login`);
    }
    return provider.oauthLogin;
  }

  private async deviceIdOf(providerAccountId: string, providerId: string, userId: string) {
    const [account] = await this.db
      .select({
        deviceId: providerAccounts.oauthDeviceId,
        registration: providerAccounts.oauthRegistration,
      })
      .from(providerAccounts)
      .where(
        and(
          ownedBy(providerAccounts, providerAccountId, userId),
          eq(providerAccounts.providerId, providerId),
        ),
      );
    if (!account) {
      throw new NotFoundException('Provider Account not found');
    }
    if (account.deviceId === null) {
      throw new ConflictException(
        "Provider Account holds an API key, which a sign-in can't replace",
      );
    }
    return account;
  }

  private async authorizeDevice(endpoint: OauthLoginEndpoint) {
    try {
      return await this.oauthLoginClient.authorizeDevice(endpoint);
    } catch (error) {
      throw asGatewayError(error);
    }
  }

  private async authorizeBrowser(endpoint: OauthLoginEndpoint) {
    try {
      return await this.oauthLoginClient.authorizeBrowser(endpoint);
    } catch (error) {
      throw asGatewayError(error);
    }
  }
}

function asGatewayError(error: unknown): unknown {
  return error instanceof OauthLoginError
    ? new BadGatewayException(error.message, { cause: error })
    : error;
}
