import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { chatEndpointOf } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { pendingBrowserSignInSchema } from '@/upstream/models/google-ai-plan';
import {
  type OauthLoginEndpoint,
  oauthLoginEndpointOf,
  type TokenPoll,
} from '@/upstream/models/oauth-device-grant';
import { ChatGptLoopback } from '@/upstream/providers/chatgpt-loopback';
import { OauthLoginClient } from '@/upstream/providers/oauth-login-client';
import { OauthSignInKeeper } from '@/upstream/providers/oauth-sign-in-keeper';
import { OauthSignInStore } from '@/upstream/providers/oauth-sign-in-store';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import type { StoredOauthSignIn } from '@/upstream/schemas/oauth-sign-in.schema';
import { FinishOauthSignInCommand } from '@/upstream/commands/impl/finish-oauth-sign-in.command';

@CommandHandler(FinishOauthSignInCommand)
export class FinishOauthSignInHandler implements ICommandHandler<FinishOauthSignInCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly loopback: ChatGptLoopback,
    private readonly oauthLoginClient: OauthLoginClient,
    private readonly signIns: OauthSignInStore,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly keeper: OauthSignInKeeper,
  ) {}

  async execute({ signInId, userId, callbackUrl }: FinishOauthSignInCommand): Promise<void> {
    const signIn = await this.signIns.find(signInId);
    if (signIn?.userId !== userId) {
      throw new NotFoundException('Sign-in not found');
    }
    if (signIn.outcome.status !== 'pending') {
      return;
    }
    if (signIn.flow !== 'callback' || signIn.encryptedCallback === undefined) {
      throw new ConflictException('This sign-in finishes on its own; nothing to paste');
    }
    if (Date.now() >= signIn.expiresAt) {
      await this.finished(signInId, signIn, { status: 'expired' });
      return;
    }
    const endpoint = await this.endpointOf(signIn);
    const decrypted: unknown = JSON.parse(this.keyCipher.decrypt(signIn.encryptedCallback));
    const pending = pendingBrowserSignInSchema.safeParse(decrypted);
    if (endpoint === null || !pending.success) {
      await this.finished(signInId, signIn, { status: 'denied' });
      return;
    }
    const exchange = await this.exchange(endpoint, pending.data, callbackUrl);
    const outcome = await this.outcomeOf(signIn, endpoint, exchange);
    await this.finished(signInId, signIn, outcome);
  }

  private async outcomeOf(
    signIn: StoredOauthSignIn,
    endpoint: OauthLoginEndpoint,
    exchange: TokenPoll,
  ): Promise<StoredOauthSignIn['outcome']> {
    if (exchange.kind === 'granted') {
      return this.keeper.keepLogin(
        signIn,
        endpoint,
        await this.chatBaseUrlOf(signIn),
        exchange.tokens,
      );
    }
    return exchange.kind === 'denied' ? { status: 'denied' } : { status: 'pending' };
  }

  private async exchange(
    endpoint: OauthLoginEndpoint,
    pending: ReturnType<typeof pendingBrowserSignInSchema.parse>,
    callbackUrl: string,
  ): Promise<TokenPoll> {
    try {
      return await this.oauthLoginClient.finishSignIn(endpoint, pending, callbackUrl);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'The sign-in could not be finished',
        { cause: error },
      );
    }
  }

  private async finished(
    signInId: string,
    signIn: StoredOauthSignIn,
    outcome: StoredOauthSignIn['outcome'],
  ): Promise<void> {
    this.loopback.close(signInId);
    await this.signIns.save(signInId, { ...signIn, outcome }, new Date());
  }

  private async endpointOf(signIn: StoredOauthSignIn): Promise<OauthLoginEndpoint | null> {
    const [provider] = await this.db
      .select({ oauthLogin: providers.oauthLogin })
      .from(providers)
      .where(eq(providers.id, signIn.providerId));
    return provider?.oauthLogin == null
      ? null
      : oauthLoginEndpointOf(provider.oauthLogin, signIn.region, signIn.deviceId);
  }

  private async chatBaseUrlOf(signIn: StoredOauthSignIn): Promise<string | undefined> {
    const [provider] = await this.db
      .select({ endpoints: providers.endpoints })
      .from(providers)
      .where(eq(providers.id, signIn.providerId));
    return provider === undefined ? undefined : chatEndpointOf(provider.endpoints)?.baseUrl;
  }
}
