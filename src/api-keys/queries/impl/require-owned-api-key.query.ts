import { Query } from '@nestjs/cqrs';

export class RequireOwnedApiKeyQuery extends Query<void> {
  constructor(
    readonly apiKeyId: string,
    readonly userId: string,
  ) {
    super();
  }
}
