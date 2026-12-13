import { Command } from '@nestjs/cqrs';
import type { Persona } from '@/routing/models/model';
import type { PersonaDraft, PersonaPatch } from '@/routing/schemas/persona.schema';

export class SavePersonaCommand extends Command<Persona> {
  constructor(
    readonly modelId: string,
    readonly userId: string,
    readonly change: { draft: PersonaDraft } | { patch: PersonaPatch; personaId: string },
  ) {
    super();
  }
}
