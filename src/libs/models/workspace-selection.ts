import { and, inArray, isNotNull, isNull, or, sql, type Column, type SQL } from 'drizzle-orm';
import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { users, usageLogs } from '@/db/schemas';

export function selectedOwner(column: Column, scope: WorkspaceSelection): SQL {
  return scope.ids === 'all' ? sql`true` : inArray(column, scope.ids);
}

export function selectedRecords(scope: WorkspaceSelection): SQL | undefined {
  if (scope.ids === 'all') return undefined;
  const id = usageLogs.userId;
  const exists = sql`exists (select 1 from ${users} where ${users.id} = ${id})`;
  return or(
    and(selectedOwner(id, scope), exists),
    scope.deleted ? and(isNotNull(id), sql`not ${exists}`) : undefined,
    scope.unknown ? isNull(id) : undefined,
  );
}
