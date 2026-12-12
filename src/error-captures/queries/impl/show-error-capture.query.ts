import { Query } from '@nestjs/cqrs';
import type { ErrorCaptureDetail } from '@/error-captures/models/error-capture';

export class ShowErrorCaptureQuery extends Query<ErrorCaptureDetail> {
  constructor(
    readonly ownerId: string,
    readonly id: string,
  ) {
    super();
  }
}
