import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { ModelGroupSummary } from '@/model-groups/models/model-group';

export class ListModelGroupsQuery extends Query<ModelGroupSummary[]> {
  constructor(readonly scope: WorkspaceSelection) {
    super();
  }
}
