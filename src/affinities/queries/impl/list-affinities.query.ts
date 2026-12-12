import { Query } from '@nestjs/cqrs';
import type { AffinityList } from '@/affinities/models/affinities';
import type { AffinityListQuery } from '@/affinities/schemas/affinity-list-query.schema';

export class ListAffinitiesQuery extends Query<AffinityList> {
  constructor(
    readonly ownerId: string,
    readonly filter: AffinityListQuery,
  ) {
    super();
  }
}
