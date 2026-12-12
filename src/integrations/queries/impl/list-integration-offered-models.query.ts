import { Query } from '@nestjs/cqrs';
import type { ListModelsResponseJson } from '@/control-plane/models/proto-json';

export class ListIntegrationOfferedModelsQuery extends Query<ListModelsResponseJson> {
  constructor(
    readonly integrationId: string,
    readonly userId: string,
  ) {
    super();
  }
}
