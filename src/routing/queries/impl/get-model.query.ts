import { Query } from '@nestjs/cqrs';
import type { ModelDetail } from '@/routing/models/model';

export class GetModelQuery extends Query<ModelDetail> {
  constructor(
    readonly modelId: string,
    readonly userId: string,
  ) {
    super();
  }
}
