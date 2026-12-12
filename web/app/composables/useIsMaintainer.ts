import { computed, type ComputedRef } from 'vue';
import { isMaintainer } from '~/lib/users';

export function useIsMaintainer(): ComputedRef<boolean> {
  const currentUser = useCurrentUser();
  return computed(() => isMaintainer(currentUser.value));
}
