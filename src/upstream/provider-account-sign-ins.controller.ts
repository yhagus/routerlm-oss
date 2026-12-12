import { Body, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { WorkspaceOwnerId } from '@/auth/decorators/current-workspace.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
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
    @WorkspaceOwnerId() ownerId: string,
    @Body({ schema: newOauthSignInSchema }) newSignIn: NewOauthSignIn,
  ): Promise<OauthSignIn> {
    return this.commandBus.execute(new StartOauthSignInCommand(newSignIn, ownerId));
  }

  @Get(':id')
  getSignIn(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) signInId: string,
  ): Promise<OauthSignIn> {
    return this.queryBus.execute(new GetOauthSignInQuery(signInId, ownerId));
  }

  @Post(':id/callback')
  async finishSignIn(
    @WorkspaceOwnerId() ownerId: string,
    @Param('id', ParseUUIDPipe) signInId: string,
    @Body({ schema: finishOauthSignInSchema }) finish: FinishOauthSignIn,
  ): Promise<OauthSignIn> {
    await this.commandBus.execute(
      new FinishOauthSignInCommand(signInId, ownerId, finish.callbackUrl),
    );
    return this.queryBus.execute(new GetOauthSignInQuery(signInId, ownerId));
  }
}
