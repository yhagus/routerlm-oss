import { Command } from '@nestjs/cqrs';

export class FinishOauthSignInCommand extends Command<void> {
  constructor(
    readonly signInId: string,
    readonly userId: string,
    readonly callbackUrl: string,
  ) {
    super();
  }
}
