import { Command } from '@nestjs/cqrs';
import type { WorkspaceUser } from '@/upstream/models/workspace-scope';

export class DeleteUpstreamModelCommand extends Command<void> {
  constructor(
    readonly upstreamModelId: string,
    readonly user: WorkspaceUser,
  ) {
    super();
  }
}
