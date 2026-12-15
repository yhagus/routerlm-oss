import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { ModelSummary } from '@/routing/models/model';

export class ListModelsQuery extends Query<ModelSummary[]> {
  constructor(readonly scope: WorkspaceSelection) {
    super();
  }
}
