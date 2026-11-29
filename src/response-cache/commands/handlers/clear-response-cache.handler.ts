import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { ResponseCache } from '@/response-cache/providers/response-cache';
import { ClearResponseCacheCommand } from '@/response-cache/commands/impl/clear-response-cache.command';

@CommandHandler(ClearResponseCacheCommand)
export class ClearResponseCacheHandler implements ICommandHandler<ClearResponseCacheCommand> {
  constructor(private readonly responseCache: ResponseCache) {}

  execute({ apiKeyId }: ClearResponseCacheCommand): Promise<void> {
    return this.responseCache.clear(apiKeyId);
  }
}
