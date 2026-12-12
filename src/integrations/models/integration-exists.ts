import type { Database } from '@/db/schemas/relations';
import { integrations } from '@/db/schemas';
import { integrationNotFound } from './integration-not-found';
import { ownedBy } from '@/libs/models/workspace-ownership';

export async function assertIntegrationExists(
  db: Database,
  id: string,
  userId: string,
): Promise<void> {
  const [found] = await db
    .select({ id: integrations.id })
    .from(integrations)
    .where(ownedBy(integrations, id, userId));
  if (!found) {
    throw integrationNotFound();
  }
}
