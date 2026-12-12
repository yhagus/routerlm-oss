import type { IncomingMessage } from 'node:http';
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { WORKSPACE_USER_ID_HEADER } from '@/auth/models/workspace';
import type { User } from '@/users/models/user';

@Injectable()
export class OnlyMaintainerNamesWorkspaceGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<IncomingMessage & { user?: User | null }>();
    const isNamingWorkspace = request.headers[WORKSPACE_USER_ID_HEADER] !== undefined;
    if (isNamingWorkspace && request.user && request.user.role !== 'maintainer') {
      throw new ForbiddenException("Only a Maintainer can open another User's workspace");
    }
    return true;
  }
}
