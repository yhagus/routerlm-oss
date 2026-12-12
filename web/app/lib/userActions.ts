import { KeyRound, Trash2, UserCog } from '@lucide/vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import type { User } from '~/lib/users';

export type UserActionKind = 'change-role' | 'reset-password' | 'delete';

export interface UserAction {
  kind: UserActionKind;
  user: User;
}

export const USER_ACTIONS: RowAction<UserActionKind>[] = [
  { id: 'change-role', label: 'Change role', icon: UserCog },
  { id: 'reset-password', label: 'Reset password', icon: KeyRound },
  { id: 'delete', label: 'Delete', icon: Trash2, isDestructive: true },
];

export function userActionKey(action: UserAction): string {
  return `${action.kind}:${action.user.id}`;
}
