import { Command } from '@nestjs/cqrs';
import type { Workspace } from '@/auth/models/workspace';

export class DeleteUpstreamModelCommand extends Command<void> {
  constructor(
    readonly upstreamModelId: string,
    readonly workspace: Workspace,
  ) {
    super();
  }
}
