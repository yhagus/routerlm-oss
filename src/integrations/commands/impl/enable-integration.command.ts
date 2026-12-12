import { Command } from '@nestjs/cqrs';

export class EnableIntegrationCommand extends Command<void> {
  constructor(
    readonly id: string,
    readonly userId: string,
  ) {
    super();
  }
}
