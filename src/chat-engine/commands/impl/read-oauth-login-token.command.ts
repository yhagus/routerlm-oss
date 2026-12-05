import { Command } from '@nestjs/cqrs';

export interface OauthLoginToken {
  accessToken: string;
  expiresAt: Date;
  identityHeaders: Record<string, string>;
  promptCacheKeyHeaderNames: readonly string[];
}

export class ReadOauthLoginTokenCommand extends Command<OauthLoginToken> {
  constructor(
    readonly providerAccountId: string,
    readonly rejectedAccessToken: string | null,
  ) {
    super();
  }
}
