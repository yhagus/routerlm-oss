import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, count, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { modelGroups, models, routes } from '@/db/schemas';
import type { ModelSummary } from '@/routing/models/model';
import { findGroupsByModelId } from '@/routing/models/model-group-memberships';
import { ListModelsQuery } from '@/routing/queries/impl/list-models.query';
import { inWorkspaceOf } from '@/libs/models/workspace-ownership';

@QueryHandler(ListModelsQuery)
export class ListModelsHandler implements IQueryHandler<ListModelsQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ userId }: ListModelsQuery): Promise<ModelSummary[]> {
    const [rows, groupsByModelId] = await Promise.all([
      this.db
        .select({
          id: models.id,
          name: models.name,
          displayName: models.displayName,
          kind: models.kind,
          isEnabled: models.isEnabled,
          createdAt: models.createdAt,
          routeCount: count(routes.id),
        })
        .from(models)
        .leftJoin(routes, eq(routes.modelId, models.id))
        .where(inWorkspaceOf(models, userId))
        .groupBy(models.id)
        .orderBy(asc(models.name)),
      findGroupsByModelId(this.db, inWorkspaceOf(modelGroups, userId)),
    ]);
    return rows.map((row) => ({ ...row, groups: groupsByModelId.get(row.id) ?? [] }));
  }
}
