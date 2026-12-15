import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { UsageSummary } from '@/usage/models/usage';
import type { UsageFilter } from '@/usage/schemas/usage.schema';

export class SummarizeUsageQuery extends Query<UsageSummary> {
  constructor(
    readonly scope: WorkspaceSelection,
    readonly filter: UsageFilter,
  ) {
    super();
  }
}
