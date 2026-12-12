import { isGlobal, type WorkspaceEntry } from '~/lib/upstream';
import { workspaceUserIdOf } from '~/lib/workspaceScope';

export function useMayChange(): (entry: WorkspaceEntry) => boolean {
  const route = useRoute();
  const currentUser = useCurrentUser();
  const isMaintainer = useIsMaintainer();
  return (entry) => {
    if (isGlobal(entry)) return isMaintainer.value;
    const workspaceOwnerId = workspaceUserIdOf(route) ?? currentUser.value?.id;
    return entry.userId === workspaceOwnerId;
  };
}
