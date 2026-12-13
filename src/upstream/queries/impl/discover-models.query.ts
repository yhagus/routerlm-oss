import { Query } from '@nestjs/cqrs';
import type { Preview } from '@/upstream/models/model-discovery';
import type { Discovery } from '@/upstream/schemas/model-discovery.schema';
export class DiscoverModelsQuery extends Query<Preview> {
  constructor(
    readonly ownerId: string,
    readonly input: Discovery,
  ) {
    super();
  }
}
