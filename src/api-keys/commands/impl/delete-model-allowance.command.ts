import { Command } from '@nestjs/cqrs';

export class DeleteModelAllowanceCommand extends Command<void> {
  constructor(
    readonly apiKeyId: string,
    readonly userId: string,
    readonly allowanceId: string,
  ) {
    super();
  }
}
