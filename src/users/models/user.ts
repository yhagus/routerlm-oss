import { users, type companies } from '@/db/schemas';

export type User = Omit<typeof users.$inferSelect, 'passwordHash'>;

export type DirectoryUser = User & Omit<typeof companies.$inferSelect, 'userId'>;

export const userColumns = {
  id: users.id,
  email: users.email,
  role: users.role,
  createdById: users.createdById,
  createdAt: users.createdAt,
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
