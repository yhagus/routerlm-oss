import type { IncomingMessage } from 'node:http';
import { createParamDecorator, type ExecutionContext, type PipeTransform } from '@nestjs/common';
import {
  WORKSPACE_USER_ID_HEADER,
  type Workspace,
  type WorkspaceRequest,
} from '@/auth/models/workspace';
import { ResolveWorkspacePipe } from '@/auth/providers/resolve-workspace.pipe';
import type { User } from '@/users/models/user';

const WorkspaceOfRequest = createParamDecorator(
  (_data: unknown, context: ExecutionContext): WorkspaceRequest => {
    const request = context.switchToHttp().getRequest<IncomingMessage & { user: User }>();
    const targetUserId = request.headers[WORKSPACE_USER_ID_HEADER];
    return {
      actor: request.user,
      targetUserId: typeof targetUserId === 'string' ? targetUserId : undefined,
    };
  },
);

const ownerOfWorkspace: PipeTransform<Workspace, User> = {
  transform: (workspace) => workspace.owner,
};

const ownerIdOfWorkspace: PipeTransform<Workspace, string> = {
  transform: (workspace) => workspace.owner.id,
};

export function CurrentWorkspace(): ParameterDecorator {
  return WorkspaceOfRequest(ResolveWorkspacePipe);
}

export function WorkspaceOwner(): ParameterDecorator {
  return WorkspaceOfRequest(ResolveWorkspacePipe, ownerOfWorkspace);
}

export function WorkspaceOwnerId(): ParameterDecorator {
  return WorkspaceOfRequest(ResolveWorkspacePipe, ownerIdOfWorkspace);
}
