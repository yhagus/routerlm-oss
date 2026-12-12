import { isGlobal, type WorkspaceEntry } from '~/lib/upstream';

export function useMayChange(): (entry: WorkspaceEntry) => boolean {
  const currentUser = useCurrentUser();
  const isMaintainer = useIsMaintainer();
  return (entry) => (isGlobal(entry) ? isMaintainer.value : entry.userId === currentUser.value?.id);
}
