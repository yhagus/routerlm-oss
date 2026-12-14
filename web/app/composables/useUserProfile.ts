import type { UserProfile } from '~/lib/users';

export function useUserProfile() {
  return useState<UserProfile | null>('user-profile', () => null);
}
