import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { UsageLogPage } from '@/usage/models/usage';
import type { UsagePageQuery } from '@/usage/schemas/usage.schema';

export class ListUsageLogsQuery extends Query<UsageLogPage> {
  constructor(
    readonly scope: WorkspaceSelection,
    readonly pageQuery: UsagePageQuery,
  ) {
    super();
  }
}
