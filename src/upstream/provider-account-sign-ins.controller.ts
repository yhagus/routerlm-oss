import { Body, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
import { StartOauthSignInCommand } from './commands/impl/start-oauth-sign-in.command';
import { FinishOauthSignInCommand } from './commands/impl/finish-oauth-sign-in.command';
import type { OauthSignIn } from './models/oauth-sign-in';
import { GetOauthSignInQuery } from './queries/impl/get-oauth-sign-in.query';
import {
  type FinishOauthSignIn,
  finishOauthSignInSchema,
  type NewOauthSignIn,
  newOauthSignInSchema,
} from './schemas/oauth-sign-in.schema';

@DashboardController('provider-accounts/sign-ins')
export class ProviderAccountSignInsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post()
  startSignIn(
    @CurrentUser() user: User,
    @Body({ schema: newOauthSignInSchema }) newSignIn: NewOauthSignIn,
  ): Promise<OauthSignIn> {
    return this.commandBus.execute(new StartOauthSignInCommand(newSignIn, user.id));
  }

  @Get(':id')
  getSignIn(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) signInId: string,
  ): Promise<OauthSignIn> {
    return this.queryBus.execute(new GetOauthSignInQuery(signInId, user.id));
  }

  @Post(':id/callback')
  async finishSignIn(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) signInId: string,
    @Body({ schema: finishOauthSignInSchema }) finish: FinishOauthSignIn,
  ): Promise<OauthSignIn> {
    await this.commandBus.execute(
      new FinishOauthSignInCommand(signInId, user.id, finish.callbackUrl),
    );
    return this.queryBus.execute(new GetOauthSignInQuery(signInId, user.id));
  }
}
