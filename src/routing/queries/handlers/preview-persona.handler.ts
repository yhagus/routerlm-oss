import { NotFoundException } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import { models } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { requireChatModel } from '@/routing/models/require-chat-model';
import { inWorkspaceOf, ownedBy } from '@/libs/models/workspace-ownership';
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
      .select({ id: models.id, name: models.name, kind: models.kind })
      .from(models)
      .where(ownedBy(models, modelId, userId));
    requireChatModel(model);
    const group = input.groupId
      ? (await findModelGroups(this.db, model.id)).find(({ id }) => id === input.groupId)
      : undefined;
    if (input.groupId && !group) throw new NotFoundException('Model Group not found');
    const shadowed =
      group &&
      (await this.db.$count(
        models,
        and(inWorkspaceOf(models, userId), eq(models.name, `${group.slug}/${model.name}`)),
      ));
    return {
      ...(shadowed ? { shadowed: true } : {}),
      concealment: CONCEALMENT,
      persona: renderPersona(model.name, group, input.instructions),
    };
  }
}
