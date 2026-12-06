import { Command } from '@nestjs/cqrs';
import type { NewModelAllowance } from '@/api-keys/schemas/model-allowance.schema';
import type { IntegrationPrincipal } from '@/integrations/models/integration';
import type { ModelAllowance } from '@/control-plane/models/customer-api-key';

export class CreateCustomerModelAllowanceCommand extends Command<ModelAllowance> {
  constructor(
    readonly integration: IntegrationPrincipal,
    readonly apiKeyId: string,
    readonly allowance: NewModelAllowance,
    readonly addToAllowedModels: boolean,
  ) {
    super();
  }
}
