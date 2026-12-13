import type { InjectionKey, Ref } from 'vue';
import { findNavigationItem, navigationGroupsFor, type NavigationItem } from './navigation';

export const WORKSPACE_SWITCHER_TARGET: InjectionKey<Readonly<Ref<HTMLElement | null>>> =
  Symbol('workspace-switcher');

export const WORKSPACE_SCOPE_HEADER = 'X-Workspace-User-Id';

export const WORKSPACE_ROUTE_PARAM = 'workspaceUserId';

const workspaceNavigationPaths = navigationGroupsFor(false).flatMap((group) =>
  group.items.map((item) => item.path),
);

export function isWorkspacePagePath(pagePath: string): boolean {
  return workspaceNavigationPaths.some(
    (navigationPath) => pagePath === navigationPath || pagePath.startsWith(`${navigationPath}/`),
  );
}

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

export function navigationItemOf(
  route: RouteWithParams & { path: string },
): NavigationItem | undefined {
  const userId = workspaceUserIdOf(route);
  const path = userId ? route.path.slice(workspaceRootPath(userId).length) : route.path;
  return findNavigationItem(path || '/');
}

export function pathInWorkspace(workspaceUserId: string | undefined, path: string): string {
  if (workspaceUserId === undefined) return path;
  const root = workspaceRootPath(workspaceUserId);
  return path === '/' ? root : `${root}${path}`;
}

export function workspaceDataKey(key: string, workspaceUserId: string | undefined): string {
  return workspaceUserId === undefined ? key : `${key}@${workspaceUserId}`;
}
