import { Command } from '@nestjs/cqrs';
import type { ModelAllowanceSummary } from '@/api-keys/models/api-key';
import type { NewModelAllowance } from '@/api-keys/schemas/model-allowance.schema';

export class CreateModelAllowanceCommand extends Command<ModelAllowanceSummary> {
  constructor(
    readonly apiKeyId: string,
    readonly userId: string,
    readonly allowance: NewModelAllowance,
    readonly addToAllowedModels: boolean,
  ) {
    super();
  }
}
