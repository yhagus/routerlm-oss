export const WORKSPACE_SCOPE_HEADER = 'X-Workspace-User-Id';

export const WORKSPACE_ROUTE_PARAM = 'workspaceUserId';

export const WORKSPACE_PAGE_PATHS = [
  '/',
  '/usage',
  '/usage/:id()',
  '/waiting-requests',
  '/affinities',
  '/error-captures',
  '/error-captures/:id()',
  '/playground',
  '/models',
  '/models/:id()',
  '/groups',
  '/providers',
  '/providers/:id()',
  '/upstream-models',
  '/api-keys',
  '/integrations',
  '/integrations/:id()',
] as const;

interface RouteWithParams {
  params: Record<string, unknown>;
}

export function workspaceUserIdOf(route: RouteWithParams): string | undefined {
  const workspaceUserId = route.params[WORKSPACE_ROUTE_PARAM];
  return typeof workspaceUserId === 'string' && workspaceUserId !== ''
    ? workspaceUserId
    : undefined;
}

export function workspaceRootPath(workspaceUserId: string): string {
  return `/users/${encodeURIComponent(workspaceUserId)}`;
}

export function pathInWorkspace(workspaceUserId: string | undefined, path: string): string {
  if (workspaceUserId === undefined) return path;
  const root = workspaceRootPath(workspaceUserId);
  return path === '/' ? root : `${root}${path}`;
}

export function workspaceDataKey(key: string, workspaceUserId: string | undefined): string {
  return workspaceUserId === undefined ? key : `${key}@${workspaceUserId}`;
}
