import { desc, eq } from 'drizzle-orm';
import { usageLogs } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';

const WORKER_WRITE_TIMEOUT_MS = 5_000;
const POLL_INTERVAL_MS = 50;

export async function writtenUsageLogs(db: Database): Promise<(typeof usageLogs.$inferSelect)[]> {
  const deadline = Date.now() + WORKER_WRITE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const written = await db.select().from(usageLogs);
    if (written.length > 0) {
      return written;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  throw new Error('The worker wrote no Usage Log');
}

export async function writtenUsageLog(db: Database): Promise<typeof usageLogs.$inferSelect> {
  const [usageLog] = await writtenUsageLogs(db);
  return usageLog;
}

export async function usageLogsOfKey(
  db: Database,
  apiKeyId: string,
): Promise<(typeof usageLogs.$inferSelect)[]> {
  return db
    .select()
    .from(usageLogs)
    .where(eq(usageLogs.apiKeyId, apiKeyId))
    .orderBy(desc(usageLogs.createdAt));
}

export function insertUsageLogsOwnedBy(
  db: Database,
  userId: string,
  rows: (typeof usageLogs.$inferInsert)[] | typeof usageLogs.$inferInsert,
) {
  const ownedRows = (Array.isArray(rows) ? rows : [rows]).map((row) => ({ ...row, userId }));
  return db.insert(usageLogs).values(ownedRows);
}
