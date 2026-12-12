import { Query } from '@nestjs/cqrs';
import type { IntegrationRotation } from '@/integrations/models/integration';

export class ListIntegrationRotationsQuery extends Query<IntegrationRotation[]> {
  constructor(
    readonly integrationId: string,
    readonly userId: string,
  ) {
    super();
  }
}
