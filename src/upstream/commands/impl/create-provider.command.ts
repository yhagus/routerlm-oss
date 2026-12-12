import { Command } from '@nestjs/cqrs';
import type { Provider } from '@/upstream/models/provider';
import type { WorkspaceUser } from '@/upstream/models/workspace-scope';
import type { NewProvider } from '@/upstream/schemas/upstream.schema';

export class CreateProviderCommand extends Command<Provider> {
  constructor(
    readonly newProvider: NewProvider,
    readonly user: WorkspaceUser,
  ) {
    super();
  }
}
