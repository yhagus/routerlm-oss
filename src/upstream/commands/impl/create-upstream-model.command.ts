import { Command } from '@nestjs/cqrs';
import type { UpstreamModel } from '@/upstream/models/upstream-model';
import type { WorkspaceUser } from '@/upstream/models/workspace-scope';
import type { NewUpstreamModel } from '@/upstream/schemas/upstream.schema';

export class CreateUpstreamModelCommand extends Command<UpstreamModel> {
  constructor(
    readonly newUpstreamModel: NewUpstreamModel,
    readonly user: WorkspaceUser,
  ) {
    super();
  }
}
