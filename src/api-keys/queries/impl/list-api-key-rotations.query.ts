import { Query } from '@nestjs/cqrs';
import type { ApiKeyRotation } from '@/api-keys/models/api-key';

export class ListApiKeyRotationsQuery extends Query<ApiKeyRotation[]> {
  constructor(
    readonly apiKeyId: string,
    readonly userId: string,
  ) {
    super();
  }
}
