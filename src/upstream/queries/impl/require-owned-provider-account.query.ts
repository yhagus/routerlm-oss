import { Query } from '@nestjs/cqrs';

export class RequireOwnedProviderAccountQuery extends Query<void> {
  constructor(
    readonly providerAccountId: string,
    readonly userId: string,
  ) {
    super();
  }
}
