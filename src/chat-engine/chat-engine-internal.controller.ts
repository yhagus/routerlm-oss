import { Public } from '@nestjs/authentication';
import { Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { RecomputeSpendLimitFlagCommand } from './commands/impl/recompute-spend-limit-flag.command';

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
}
