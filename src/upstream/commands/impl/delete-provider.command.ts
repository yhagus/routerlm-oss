import { Command } from '@nestjs/cqrs';
import type { WorkspaceUser } from '@/upstream/models/workspace-scope';

export class DeleteProviderCommand extends Command<void> {
  constructor(
    readonly providerId: string,
    readonly user: WorkspaceUser,
  ) {
    super();
  }
}
