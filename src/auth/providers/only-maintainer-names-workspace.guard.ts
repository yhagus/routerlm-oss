import { USER_FILTER_HEADER } from '@/auth/models/workspace-selection';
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
    const filtering = request.headers[USER_FILTER_HEADER] !== undefined;
    if (filtering && (isNamingWorkspace || request.method !== 'GET')) {
      throw new ForbiddenException('The User filter is only available for main dashboard reads');
    }
    if ((isNamingWorkspace || filtering) && request.user && request.user.role !== 'maintainer') {
      throw new ForbiddenException("Only a Maintainer can open another User's workspace");
    }
    return true;
  }
}
