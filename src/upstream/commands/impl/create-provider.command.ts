import { Command } from '@nestjs/cqrs';
import type { Provider } from '@/upstream/models/provider';
import type { Workspace } from '@/auth/models/workspace';
import type { NewProvider } from '@/upstream/schemas/upstream.schema';

export class CreateProviderCommand extends Command<Provider> {
  constructor(
    readonly newProvider: NewProvider,
    readonly workspace: Workspace,
  ) {
    super();
  }
}
