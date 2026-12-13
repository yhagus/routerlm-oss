import { Command } from '@nestjs/cqrs';
import type { Persona } from '@/routing/models/model';
import type { PersonaDraft } from '@/routing/schemas/persona.schema';

export class SavePersonaCommand extends Command<Persona> {
  constructor(
    readonly modelId: string,
    readonly userId: string,
    readonly draft: PersonaDraft,
    readonly personaId?: string,
  ) {
    super();
  }
}
