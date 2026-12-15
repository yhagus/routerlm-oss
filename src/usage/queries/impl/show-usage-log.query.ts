import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { UsageLogDetail } from '@/usage/models/usage';

export class ShowUsageLogQuery extends Query<UsageLogDetail> {
  constructor(
    readonly scope: WorkspaceSelection,
    readonly id: string,
  ) {
    super();
  }
}
