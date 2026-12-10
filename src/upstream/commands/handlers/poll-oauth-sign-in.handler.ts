import { Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { chatEndpointOf } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { SECOND_MS } from '@/libs/models/duration';
import { OauthSignInPolling } from '@/upstream/jobs/oauth-sign-in-polling';
import { oauthLoginEndpointOf } from '@/upstream/models/oauth-device-grant';
import { OauthLoginClient } from '@/upstream/providers/oauth-login-client';
import { OauthSignInKeeper } from '@/upstream/providers/oauth-sign-in-keeper';
import { OauthSignInStore } from '@/upstream/providers/oauth-sign-in-store';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import type { StoredOauthSignIn } from '@/upstream/schemas/oauth-sign-in.schema';
import { PollOauthSignInCommand } from '@/upstream/commands/impl/poll-oauth-sign-in.command';

const SLOW_DOWN_SECONDS = 5;

@CommandHandler(PollOauthSignInCommand)
export class PollOauthSignInHandler implements ICommandHandler<PollOauthSignInCommand> {
  private readonly logger = new Logger(PollOauthSignInHandler.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly oauthLoginClient: OauthLoginClient,
    private readonly signIns: OauthSignInStore,
    private readonly polling: OauthSignInPolling,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly keeper: OauthSignInKeeper,
  ) {}

  async execute({ signInId }: PollOauthSignInCommand): Promise<void> {
    const signIn = await this.signIns.find(signInId);
    if (signIn?.outcome.status !== 'pending' || signIn.flow !== 'device-code') {
      return;
    }
    const outcome = await this.poll(signIn);
    const polled: StoredOauthSignIn = {
      ...signIn,
      outcome,
      pollIntervalSeconds: signIn.pollIntervalSeconds + (outcome.slowDown ? SLOW_DOWN_SECONDS : 0),
    };
    await this.signIns.save(signInId, polled, new Date());
    if (outcome.status === 'pending') {
      await this.polling.pollIn(signInId, polled.pollIntervalSeconds * SECOND_MS);
    }
  }

  private async poll(
    signIn: StoredOauthSignIn,
  ): Promise<StoredOauthSignIn['outcome'] & { slowDown?: boolean }> {
    const createdProviderAccountId = await this.keeper.providerAccountCreatedBy(signIn);
    if (createdProviderAccountId !== undefined) {
      return { status: 'completed', providerAccountId: createdProviderAccountId };
    }
    if (Date.now() >= signIn.expiresAt) {
      return { status: 'expired' };
    }
    const [provider] = await this.db
      .select({ endpoints: providers.endpoints, oauthLogin: providers.oauthLogin })
      .from(providers)
      .where(eq(providers.id, signIn.providerId));
    if (!provider?.oauthLogin) {
      return { status: 'denied' };
    }
    const endpoint = oauthLoginEndpointOf(provider.oauthLogin, signIn.region, signIn.deviceId);
    if (
      endpoint === null ||
      signIn.encryptedDeviceCode === undefined ||
      signIn.userCode === undefined
    ) {
      return { status: 'denied' };
    }
    const poll = await this.oauthLoginClient.pollToken(endpoint, {
      deviceCode: this.keyCipher.decrypt(signIn.encryptedDeviceCode),
      userCode: signIn.userCode,
    });
    switch (poll.kind) {
      case 'granted':
        return this.keeper.keepLogin(
          signIn,
          endpoint,
          chatEndpointOf(provider.endpoints)?.baseUrl,
          poll.tokens,
        );
      case 'pending':
        return { status: 'pending' };
      case 'slow-down':
        return { status: 'pending', slowDown: true };
      case 'denied':
        return { status: 'denied' };
      case 'expired':
        return { status: 'expired' };
      case 'unanswered':
        this.logger.warn(`A sign-in poll got no usable answer (${poll.reason}); polling again`);
        return { status: 'pending' };
    }
  }
}
