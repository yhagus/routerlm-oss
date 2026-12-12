import { and, count, eq, ne } from 'drizzle-orm';
import type { Transaction } from '@/db/schemas/relations';
import { type UserRole, users } from '@/db/schemas';

export async function isLastMaintainer(
  tx: Transaction,
  user: { id: string; role: UserRole },
): Promise<boolean> {
  if (user.role !== 'maintainer') {
    return false;
  }
  const [{ otherMaintainerCount }] = await tx
    .select({ otherMaintainerCount: count() })
    .from(users)
    .where(and(eq(users.role, 'maintainer'), ne(users.id, user.id)));
  return otherMaintainerCount === 0;
}
