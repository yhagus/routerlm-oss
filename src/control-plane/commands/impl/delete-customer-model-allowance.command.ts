import { Command } from '@nestjs/cqrs';
import type { IntegrationPrincipal } from '@/integrations/models/integration';

export class DeleteCustomerModelAllowanceCommand extends Command<void> {
  constructor(
    readonly integration: IntegrationPrincipal,
    readonly apiKeyId: string,
    readonly allowanceId: string,
  ) {
    super();
  }
}
