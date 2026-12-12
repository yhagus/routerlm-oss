import { pathInWorkspace, workspaceUserIdOf } from '~/lib/workspaceScope';

export function useWorkspacePath(): (path: string) => string {
  const route = useRoute();
  return (path) => pathInWorkspace(workspaceUserIdOf(route), path);
}
