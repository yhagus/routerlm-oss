import { Query } from '@nestjs/cqrs';
import type { PersonaPreviewInput } from '@/routing/schemas/persona.schema';

export type PersonaPreview = { concealment: string; persona: string; shadowed?: true };

export class PreviewPersonaQuery extends Query<PersonaPreview> {
  constructor(
    readonly modelId: string,
    readonly userId: string,
    readonly input: PersonaPreviewInput,
  ) {
    super();
  }
}
