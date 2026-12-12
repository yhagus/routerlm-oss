import { Command } from '@nestjs/cqrs';
import type { ModelAllowanceSummary } from '@/api-keys/models/api-key';
import type { ModelAllowanceChanges } from '@/api-keys/schemas/model-allowance.schema';

export class UpdateModelAllowanceCommand extends Command<ModelAllowanceSummary> {
  constructor(
    readonly apiKeyId: string,
    readonly userId: string,
    readonly allowanceId: string,
    readonly changes: ModelAllowanceChanges,
    readonly addToAllowedModels: boolean,
  ) {
    super();
  }
}
