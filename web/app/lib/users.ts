export type UserRole = 'maintainer' | 'tenant';

export const DEFAULT_NEW_USER_ROLE: UserRole = 'tenant';

export const userRoleLabels: Record<UserRole, string> = {
  maintainer: 'Maintainer',
  tenant: 'Tenant',
};

export const userRoleOptions: { value: UserRole; label: string }[] = [
  { value: 'maintainer', label: userRoleLabels.maintainer },
  { value: 'tenant', label: userRoleLabels.tenant },
];

export interface User {
  id: string;
  email: string;
  role: UserRole;
  createdById: string | null;
  createdAt: string;
}

export const MIN_PASSWORD_LENGTH = 8;

export function isMaintainer(user: User | null | undefined): boolean {
  return user?.role === 'maintainer';
}
