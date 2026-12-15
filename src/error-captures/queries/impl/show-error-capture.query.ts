import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { Query } from '@nestjs/cqrs';
import type { ErrorCaptureDetail } from '@/error-captures/models/error-capture';

export class ShowErrorCaptureQuery extends Query<ErrorCaptureDetail> {
  constructor(
    readonly scope: WorkspaceSelection,
    readonly id: string,
  ) {
    super();
  }
}
