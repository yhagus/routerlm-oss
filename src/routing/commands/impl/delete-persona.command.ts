import { Command } from '@nestjs/cqrs';

export class DeletePersonaCommand extends Command<void> {
  constructor(
    readonly modelId: string,
    readonly userId: string,
    readonly personaId: string,
  ) {
    super();
  }
}
