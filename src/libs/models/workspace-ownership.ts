import { and, type Column, eq, type SQL } from 'drizzle-orm';

interface WorkspaceOwnedTable {
  userId: Column;
}

interface WorkspaceOwnedRowTable extends WorkspaceOwnedTable {
  id: Column;
}

export function inWorkspaceOf(table: WorkspaceOwnedTable, ownerId: string): SQL {
  return eq(table.userId, ownerId);
}

export function ownedBy(
  table: WorkspaceOwnedRowTable,
  id: string,
  ownerId: string,
): SQL | undefined {
  return and(eq(table.id, id), inWorkspaceOf(table, ownerId));
}
