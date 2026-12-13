import { BadRequestException, NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { models } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { ownedBy } from '@/libs/models/workspace-ownership';
import { findModelGroups } from '@/routing/models/model-group-memberships';
import { CONCEALMENT, renderPersona } from '@/routing/models/persona';
import {
  type PersonaPreview,
  PreviewPersonaQuery,
} from '@/routing/queries/impl/preview-persona.query';

@QueryHandler(PreviewPersonaQuery)
export class PreviewPersonaHandler implements IQueryHandler<PreviewPersonaQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ modelId, userId, input }: PreviewPersonaQuery): Promise<PersonaPreview> {
    const [model] = await this.db
      .select({ name: models.name, kind: models.kind })
      .from(models)
      .where(ownedBy(models, modelId, userId));
    if (!model) throw new NotFoundException('Model not found');
    if (model.kind !== 'chat')
      throw new BadRequestException('Persona is available only for chat Models');
    const group = input.groupId
      ? (await findModelGroups(this.db, modelId)).find(({ id }) => id === input.groupId)
      : undefined;
    if (input.groupId && !group) throw new NotFoundException('Model Group not found');
    return {
      concealment: CONCEALMENT,
      persona: renderPersona(model.name, group, input.instructions),
    };
  }
}
