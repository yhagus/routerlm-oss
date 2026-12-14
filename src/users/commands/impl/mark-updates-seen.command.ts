import { Command } from '@nestjs/cqrs';

export class MarkUpdatesSeenCommand extends Command<{ lastSeenVersion: string }> {
  constructor(
    readonly userId: string,
    readonly version: string,
  ) {
    super();
  }
}
