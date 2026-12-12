import type { User } from '@/users/models/user';

export const WORKSPACE_USER_ID_HEADER = 'x-workspace-user-id';

export interface Workspace {
  owner: User;
  actor: User;
}

export interface WorkspaceRequest {
  actor: User;
  targetUserId: string | undefined;
}
