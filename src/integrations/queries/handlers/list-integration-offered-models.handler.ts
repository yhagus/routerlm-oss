import { type IQueryHandler, QueryBus, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  type ListModelsResponseJson,
  listModelsResponseJsonOf,
} from '@/control-plane/models/proto-json';
import { ListIntegrationModelsQuery } from '@/control-plane/queries/impl/list-integration-models.query';
import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { integrationOwnedBy } from '@/integrations/models/integration-exists';
import { integrationNotFound } from '@/integrations/models/integration-not-found';
import { ListIntegrationOfferedModelsQuery } from '@/integrations/queries/impl/list-integration-offered-models.query';

@QueryHandler(ListIntegrationOfferedModelsQuery)
export class ListIntegrationOfferedModelsHandler implements IQueryHandler<ListIntegrationOfferedModelsQuery> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly queryBus: QueryBus,
  ) {}

  async execute({
    integrationId,
    userId,
  }: ListIntegrationOfferedModelsQuery): Promise<ListModelsResponseJson> {
    const [integration] = await this.db
      .select({
        integrationId: integrations.id,
        userId: integrations.userId,
        integrationName: integrations.name,
        allowedModelIds: integrations.allowedModelIds,
        allowedModelGroupIds: integrations.allowedModelGroupIds,
        hasDirectUpstreamAccess: integrations.directUpstreamAccess,
      })
      .from(integrations)
      .where(integrationOwnedBy(integrationId, userId));
    if (!integration) {
      throw integrationNotFound();
    }
    const models = await this.queryBus.execute(new ListIntegrationModelsQuery(integration));
    return listModelsResponseJsonOf(models);
  }
}
