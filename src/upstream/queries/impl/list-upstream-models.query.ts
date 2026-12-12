import { Query } from '@nestjs/cqrs';
import type { ListedUpstreamModel } from '@/upstream/models/upstream-model';
import type { UpstreamModelListQuery } from '@/upstream/schemas/upstream-model-list-query.schema';

export class ListUpstreamModelsQuery extends Query<ListedUpstreamModel[]> {
  constructor(
    readonly userId: string,
    readonly filter: UpstreamModelListQuery = {},
  ) {
    super();
  }
}
