import { Command } from '@nestjs/cqrs';
import type { Workspace } from '@/auth/models/workspace';

export class DeleteProviderCommand extends Command<void> {
  constructor(
    readonly providerId: string,
    readonly workspace: Workspace,
  ) {
    super();
  }
}
