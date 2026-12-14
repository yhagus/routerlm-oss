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

export interface Brand {
  brandName: string;
  brandLogo: string | null;
}
export interface Company extends Brand {
  brandSlug: string | null;
}
export interface DirectoryUser extends User, Company {}
export type Language = 'en' | 'id';
export interface UserProfile extends Company {
  language: Language;
  lastSeenVersion: string | null;
  mustChangePassword: boolean;
}
export interface Invitation {
  id: string;
  email: string;
  status: 'pending' | 'expired';
  deliveryStatus: 'queued' | 'sent' | 'failed';
  createdAt: string;
  invitedBy: string | null;
  lastSentAt: string | null;
  expiresAt: string | null;
}
export interface SetupStatus {
  isSetupRequired: boolean;
  emailEnabled: boolean;
}
export const emailSetupHint = 'Configure SMTP in Settings to send email.';
