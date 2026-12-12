import { Command } from '@nestjs/cqrs';
import type { Provider } from '@/upstream/models/provider';
import type { WorkspaceUser } from '@/upstream/models/workspace-scope';
import type { ProviderChanges } from '@/upstream/schemas/upstream.schema';

export class UpdateProviderCommand extends Command<Provider> {
  constructor(
    readonly providerId: string,
    readonly user: WorkspaceUser,
    readonly changes: ProviderChanges,
  ) {
    super();
  }
}
