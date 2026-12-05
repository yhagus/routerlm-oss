import { Command } from '@nestjs/cqrs';

export class DeleteModelAllowanceCommand extends Command<void> {
  constructor(
    readonly apiKeyId: string,
    readonly allowanceId: string,
  ) {
    super();
  }
}
