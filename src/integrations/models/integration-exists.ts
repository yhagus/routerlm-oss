import { and, eq, type SQL } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { integrationNotFound } from './integration-not-found';

export function integrationOwnedBy(integrationId: string, userId: string): SQL | undefined {
  return and(eq(integrations.id, integrationId), eq(integrations.userId, userId));
}

export async function assertIntegrationExists(
  db: Database,
  id: string,
  userId: string,
): Promise<void> {
  const [found] = await db
    .select({ id: integrations.id })
    .from(integrations)
    .where(integrationOwnedBy(id, userId));
  if (!found) {
    throw integrationNotFound();
  }
}
