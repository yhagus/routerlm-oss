import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  type OauthLoginToken,
  ReadOauthLoginTokenCommand,
} from '@/chat-engine/commands/impl/read-oauth-login-token.command';
import {
  CredentialUnavailableError,
  NotAnOauthLoginError,
  OauthLoginRefusedError,
  type ProviderAccountCredential,
} from '@/upstream/models/provider-account-credential';
import { ProviderAccountCredentials } from '@/upstream/providers/provider-account-credentials';

const NOT_AN_OAUTH_LOGIN = 'Provider Account holds no OAuth Login';

@CommandHandler(ReadOauthLoginTokenCommand)
export class ReadOauthLoginTokenHandler implements ICommandHandler<ReadOauthLoginTokenCommand> {
  constructor(private readonly credentials: ProviderAccountCredentials) {}

  async execute({
    providerAccountId,
    rejectedAccessToken,
  }: ReadOauthLoginTokenCommand): Promise<OauthLoginToken> {
    const credential = await this.readCredential(providerAccountId, rejectedAccessToken);
    if (credential.expiresAt === null) {
      throw new NotFoundException(NOT_AN_OAUTH_LOGIN);
    }
    return {
      accessToken: credential.secret,
      expiresAt: credential.expiresAt,
      identityHeaders: credential.identityHeaders,
      promptCacheKeyHeaderNames: credential.promptCacheKeyHeaderNames,
    };
  }

  private async readCredential(
    providerAccountId: string,
    rejectedAccessToken: string | null,
  ): Promise<ProviderAccountCredential> {
    try {
      if (rejectedAccessToken === null) {
        return await this.credentials.credentialOf(providerAccountId);
      }
      return await this.credentials.credentialAfterRejection(
        providerAccountId,
        rejectedCredentialOf(rejectedAccessToken),
      );
    } catch (error) {
      throw asHttpRefusal(error);
    }
  }
}

function rejectedCredentialOf(accessToken: string): ProviderAccountCredential {
  return {
    secret: accessToken,
    identityHeaders: {},
    promptCacheKeyHeaderNames: [],
    expiresAt: null,
  };
}

function asHttpRefusal(error: unknown): unknown {
  if (error instanceof NotAnOauthLoginError) {
    return new NotFoundException(NOT_AN_OAUTH_LOGIN);
  }
  if (error instanceof OauthLoginRefusedError) {
    return new ConflictException(error.message);
  }
  if (error instanceof CredentialUnavailableError) {
    return new ServiceUnavailableException(error.message);
  }
  return error;
}
