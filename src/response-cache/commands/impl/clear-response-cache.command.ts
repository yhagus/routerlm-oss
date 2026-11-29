import { Command } from '@nestjs/cqrs';

export class ClearResponseCacheCommand extends Command<void> {
  constructor(readonly apiKeyId: string) {
    super();
  }
}
