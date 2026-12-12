import { Command } from '@nestjs/cqrs';
import type { CreatedApiKey } from '@/api-keys/models/api-key';
import type { NewApiKeyWithModelAllowances } from '@/api-keys/schemas/model-allowance.schema';

export class CreateApiKeyCommand extends Command<CreatedApiKey> {
  constructor(
    readonly newKey: NewApiKeyWithModelAllowances,
    readonly ownerId: string,
    readonly actorId: string,
  ) {
    super();
  }
}
