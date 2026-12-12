import { Query } from '@nestjs/cqrs';
import type { ModelSummary } from '@/routing/models/model';

export class ListModelsQuery extends Query<ModelSummary[]> {
  constructor(readonly userId: string) {
    super();
  }
}
