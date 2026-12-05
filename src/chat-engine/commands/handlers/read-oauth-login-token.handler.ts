import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  type OauthLoginToken,
  ReadOauthLoginTokenCommand,
} from '@/chat-engine/commands/impl/read-oauth-login-token.command';
import {
  CredentialUnavailableError,
  NotAnOauthLoginError,
  type OauthLoginCredential,
  OauthLoginRefusedError,
} from '@/upstream/models/provider-account-credential';
import { ProviderAccountCredentials } from '@/upstream/providers/provider-account-credentials';

@CommandHandler(ReadOauthLoginTokenCommand)
export class ReadOauthLoginTokenHandler implements ICommandHandler<ReadOauthLoginTokenCommand> {
  constructor(private readonly credentials: ProviderAccountCredentials) {}

  async execute({
    providerAccountId,
    rejectedAccessToken,
  }: ReadOauthLoginTokenCommand): Promise<OauthLoginToken> {
    const credential = await this.readLoginCredential(providerAccountId, rejectedAccessToken);
    return {
      accessToken: credential.secret,
      expiresAt: credential.expiresAt,
      identityHeaders: credential.identityHeaders,
      promptCacheKeyHeaderNames: credential.promptCacheKeyHeaderNames,
    };
  }

  private async readLoginCredential(
    providerAccountId: string,
    rejectedAccessToken: string | null,
  ): Promise<OauthLoginCredential> {
    try {
      if (rejectedAccessToken !== null) {
        return await this.credentials.credentialAfterRejection(
          providerAccountId,
          rejectedAccessToken,
        );
      }
      const credential = await this.credentials.credentialOf(providerAccountId);
      if (credential.kind !== 'oauth-login') {
        throw new NotAnOauthLoginError();
      }
      return credential;
    } catch (error) {
      throw asHttpRefusal(error);
    }
  }
}

function asHttpRefusal(error: unknown): unknown {
  if (error instanceof NotAnOauthLoginError) {
    return new NotFoundException(error.message);
  }
  if (error instanceof OauthLoginRefusedError) {
    return new ConflictException(error.message);
  }
  if (error instanceof CredentialUnavailableError) {
    return new ServiceUnavailableException(error.message);
  }
  return error;
}
