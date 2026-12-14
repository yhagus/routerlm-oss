import { Building2, KeyRound, Trash2, UserCog } from '@lucide/vue';
import type { RowAction } from '~/components/RowActionsMenu.vue';
import type { DirectoryUser } from '~/lib/users';

export type UserActionKind = 'company' | 'change-role' | 'reset-password' | 'delete';

export interface UserAction {
  kind: UserActionKind;
  user: DirectoryUser;
}

export const USER_ACTIONS: RowAction<UserActionKind>[] = [
  { id: 'company', label: 'Edit company', icon: Building2 },
  { id: 'change-role', label: 'Change role', icon: UserCog },
  { id: 'reset-password', label: 'Reset password', icon: KeyRound },
  { id: 'delete', label: 'Delete', icon: Trash2, isDestructive: true },
];
