import { Query } from '@nestjs/cqrs';
import type { Overview, OverviewRange } from '@/overview/models/overview';

export class ShowOverviewQuery extends Query<Overview> {
  constructor(
    readonly ownerId: string,
    readonly range: OverviewRange,
  ) {
    super();
  }
}
