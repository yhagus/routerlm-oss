import { Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { unusedConstellationName } from '@/upstream/models/constellation-name';
import type { OauthLoginEndpoint } from '@/upstream/models/oauth-device-grant';
import { type OauthTokens, storedOauthTokens } from '@/upstream/models/provider-account';
import type { StoredOauthSignIn } from '@/upstream/schemas/oauth-sign-in.schema';
import { OauthLoginClient } from './oauth-login-client';
import { OauthRefreshLock } from './oauth-refresh-lock';
import { ProviderKeyCipher } from './provider-key-cipher';

export type KeptLogin = StoredOauthSignIn['outcome'];

export class OauthSignInKeeper {
  private readonly logger = new Logger(OauthSignInKeeper.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly keyCipher: ProviderKeyCipher,
    private readonly refreshLock: OauthRefreshLock,
    private readonly snapshot: SnapshotService,
    private readonly oauthLoginClient: OauthLoginClient,
  ) {}

  async providerAccountCreatedBy(signIn: StoredOauthSignIn): Promise<string | undefined> {
    if (signIn.providerAccountId !== undefined) {
      return undefined;
    }
    const [created] = await this.db
      .select({ id: providerAccounts.id })
      .from(providerAccounts)
      .where(
        and(
          eq(providerAccounts.providerId, signIn.providerId),
          eq(providerAccounts.oauthDeviceId, signIn.deviceId),
        ),
      );
    return created?.id;
  }

  async keepLogin(
    signIn: StoredOauthSignIn,
    endpoint: OauthLoginEndpoint,
    chatBaseUrl: string | undefined,
    tokens: OauthTokens,
  ): Promise<KeptLogin> {
    try {
      return await this.storeLogin(signIn, endpoint, chatBaseUrl, tokens);
    } catch (error) {
      this.logger.error(
        `A sign-in was approved, but its OAuth Login could not be kept: ${failureOf(error)}`,
      );
      return { status: 'denied' };
    }
  }

  private async storeLogin(
    signIn: StoredOauthSignIn,
    endpoint: OauthLoginEndpoint,
    chatBaseUrl: string | undefined,
    tokens: OauthTokens,
  ): Promise<KeptLogin> {
    if (signIn.providerAccountId === undefined) {
      return {
        status: 'completed',
        providerAccountId: await this.createProviderAccount(signIn, endpoint, chatBaseUrl, tokens),
      };
    }
    if (!(await this.replaceLogin(signIn.providerAccountId, signIn, tokens))) {
      this.logger.warn(
        `Provider Account ${signIn.providerAccountId} was deleted before its sign-in was approved`,
      );
      return { status: 'denied' };
    }
    return { status: 'completed', providerAccountId: signIn.providerAccountId };
  }

  private async replaceLogin(
    providerAccountId: string,
    signIn: StoredOauthSignIn,
    tokens: OauthTokens,
  ): Promise<boolean> {
    const grantedAt = new Date();
    const replaced = await this.refreshLock.run(providerAccountId, () =>
      this.db
        .update(providerAccounts)
        .set({
          ...storedOauthTokens(this.keyCipher, tokens, grantedAt),
          oauthRegion: signIn.region,
          isEnabled: true,
          disabledReason: null,
        })
        .where(eq(providerAccounts.id, providerAccountId))
        .returning({ id: providerAccounts.id }),
    );
    if (replaced.length === 0) {
      return false;
    }
    await this.snapshot.changed();
    return true;
  }

  private async createProviderAccount(
    signIn: StoredOauthSignIn,
    endpoint: OauthLoginEndpoint,
    chatBaseUrl: string | undefined,
    tokens: OauthTokens,
  ): Promise<string> {
    const grantedAt = new Date();
    const name =
      (await this.signedInName(endpoint, chatBaseUrl, tokens)) ??
      (await this.generateName(signIn.providerId, signIn.userId));
    const [created] = await this.db
      .insert(providerAccounts)
      .values({
        userId: signIn.userId,
        providerId: signIn.providerId,
        name,
        credentialKind: 'oauth-login',
        ...storedOauthTokens(this.keyCipher, tokens, grantedAt),
        oauthRegion: signIn.region,
        oauthDeviceId: signIn.deviceId,
      })
      .onConflictDoNothing()
      .returning({ id: providerAccounts.id });
    if (created === undefined) {
      const existing = await this.providerAccountCreatedBy(signIn);
      if (existing === undefined) {
        throw new Error('The Provider Account of this sign-in vanished after a conflict');
      }
      return existing;
    }
    await this.snapshot.changed();
    return created.id;
  }

  private async signedInName(
    endpoint: OauthLoginEndpoint,
    chatBaseUrl: string | undefined,
    tokens: OauthTokens,
  ): Promise<string | null> {
    const { codexAccount } = tokens;
    if (codexAccount !== undefined) {
      return accountName(codexAccount.email, codexAccount.planType);
    }
    if (endpoint.flow === 'freepi') {
      const profile = await this.oauthLoginClient.readFreePiProfile(
        endpoint.authHost,
        tokens.accessToken,
      );
      return accountName(profile?.nickname?.trim(), profile?.levelName);
    }
    if (endpoint.flow === 'google-ai-plan') {
      return null;
    }
    if (chatBaseUrl === undefined) return null;
    const profile = await this.oauthLoginClient.readKimiCodeProfile(
      chatBaseUrl,
      tokens.accessToken,
    );
    return accountName(profile?.nickname?.trim() || profile?.email, profile?.levelName);
  }

  private async generateName(providerId: string, userId: string): Promise<string> {
    const siblings = await this.db
      .select({ name: providerAccounts.name })
      .from(providerAccounts)
      .where(and(eq(providerAccounts.providerId, providerId), eq(providerAccounts.userId, userId)));
    return unusedConstellationName(new Set(siblings.map((sibling) => sibling.name)));
  }
}

function failureOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.cause instanceof Error ? error.cause.message : error.message;
}

function accountName(
  who: string | null | undefined,
  plan: string | null | undefined,
): string | null {
  const trimmedWho = who?.trim();
  if (!trimmedWho) {
    return null;
  }
  const trimmedPlan = plan?.trim();
  return trimmedPlan ? `${trimmedWho} (${trimmedPlan})` : trimmedWho;
}
