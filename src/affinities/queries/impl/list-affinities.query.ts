import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { AffinityList } from '@/affinities/models/affinities';
import type { AffinityListQuery } from '@/affinities/schemas/affinity-list-query.schema';

export class ListAffinitiesQuery extends Query<AffinityList> {
  constructor(
    readonly scope: WorkspaceSelection,
    readonly filter: AffinityListQuery,
  ) {
    super();
  }
}
