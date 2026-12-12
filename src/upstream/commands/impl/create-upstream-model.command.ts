import { Command } from '@nestjs/cqrs';
import type { UpstreamModel } from '@/upstream/models/upstream-model';
import type { Workspace } from '@/auth/models/workspace';
import type { NewUpstreamModel } from '@/upstream/schemas/upstream.schema';

export class CreateUpstreamModelCommand extends Command<UpstreamModel> {
  constructor(
    readonly newUpstreamModel: NewUpstreamModel,
    readonly workspace: Workspace,
  ) {
    super();
  }
}
