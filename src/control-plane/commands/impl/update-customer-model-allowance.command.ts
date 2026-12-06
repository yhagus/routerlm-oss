import { Command } from '@nestjs/cqrs';
import type { ModelAllowanceChanges } from '@/api-keys/schemas/model-allowance.schema';
import type { IntegrationPrincipal } from '@/integrations/models/integration';
import type { ModelAllowance } from '@/control-plane/models/customer-api-key';

export class UpdateCustomerModelAllowanceCommand extends Command<ModelAllowance> {
  constructor(
    readonly integration: IntegrationPrincipal,
    readonly apiKeyId: string,
    readonly allowanceId: string,
    readonly changes: ModelAllowanceChanges,
    readonly addToAllowedModels: boolean,
  ) {
    super();
  }
}
