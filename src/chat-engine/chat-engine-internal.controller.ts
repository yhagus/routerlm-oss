import { Public } from '@nestjs/authentication';
import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import {
  type OauthLoginToken,
  ReadOauthLoginTokenCommand,
} from './commands/impl/read-oauth-login-token.command';
import { RecomputeModelAllowanceSpendLimitFlagCommand } from './commands/impl/recompute-model-allowance-spend-limit-flag.command';
import { RecomputeSpendLimitFlagCommand } from './commands/impl/recompute-spend-limit-flag.command';
import {
  type OauthLoginTokenRequest,
  oauthLoginTokenRequestSchema,
} from './schemas/oauth-login-token-request.schema';

export const CHAT_ENGINE_INTERNAL_API_PREFIX = 'internal/chat-engine';

@Public()
@Controller(CHAT_ENGINE_INTERNAL_API_PREFIX)
export class ChatEngineInternalController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('api-keys/:apiKeyId/spend-limit-flag')
  @HttpCode(HttpStatus.OK)
  async recomputeSpendLimitFlag(
    @Param('apiKeyId', ParseUUIDPipe) apiKeyId: string,
  ): Promise<{ isReached: boolean }> {
    const isReached = await this.commandBus.execute(new RecomputeSpendLimitFlagCommand(apiKeyId));
    return { isReached };
  }

  @Post('model-allowances/:modelAllowanceId/spend-limit-flag')
  @HttpCode(HttpStatus.OK)
  async recomputeModelAllowanceSpendLimitFlag(
    @Param('modelAllowanceId', ParseUUIDPipe) modelAllowanceId: string,
  ): Promise<{ isReached: boolean }> {
    const isReached = await this.commandBus.execute(
      new RecomputeModelAllowanceSpendLimitFlagCommand(modelAllowanceId),
    );
    return { isReached };
  }

  @Post('provider-accounts/:providerAccountId/oauth-login-token')
  @HttpCode(HttpStatus.OK)
  readOauthLoginToken(
    @Param('providerAccountId', ParseUUIDPipe) providerAccountId: string,
    @Body({ schema: oauthLoginTokenRequestSchema }) { rejectedAccessToken }: OauthLoginTokenRequest,
  ): Promise<OauthLoginToken> {
    return this.commandBus.execute(
      new ReadOauthLoginTokenCommand(providerAccountId, rejectedAccessToken ?? null),
    );
  }
}
