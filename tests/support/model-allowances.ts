import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { apiKeyAllowances } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';

export interface NewModelAllowance {
  label?: string | null;
  modelIds?: string[];
  modelGroupIds?: string[];
  spendLimit?: number | null;
  requestRate?: number | null;
  concurrencyLimit?: number | null;
  priority?: number | null;
  createdAt?: Date;
}

export async function insertModelAllowance(
  app: NestNodeApplication,
  db: Database,
  apiKeyId: string,
  allowance: NewModelAllowance,
): Promise<string> {
  const [created] = await db
    .insert(apiKeyAllowances)
    .values({ apiKeyId, ...allowance })
    .returning({ id: apiKeyAllowances.id });
  await app.get(SnapshotService).changed();
  return created.id;
}

export async function setModelAllowanceSpent(
  app: NestNodeApplication,
  db: Database,
  allowanceId: string,
  spent: number,
): Promise<void> {
  await db.update(apiKeyAllowances).set({ spent }).where(eq(apiKeyAllowances.id, allowanceId));
  await app.get(SpendLimitFlags).recomputeAllowance(allowanceId);
}
