import type { WorkspaceSelection } from '@/auth/models/workspace-selection';
import { selectedOwner } from '@/libs/models/workspace-selection';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, inArray } from 'drizzle-orm';
import { apiKeys } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import type { WaitingCaller } from '@/inference/schemas/waiting-request.schema';
import { type DescribedWaiter, WaitingLines } from './waiting-lines';

@Injectable()
export class WorkspaceWaiters {
  constructor(
    private readonly waitingLines: WaitingLines,
    @InjectDrizzle() private readonly db: Database,
  ) {}

  async of(scope: WorkspaceSelection): Promise<DescribedWaiter[]> {
    const waiters = await this.waitingLines.describedWaiters();
    const ownApiKeyIds = await this.ownApiKeyIdsAmong(scope, waiters);
    return waiters.filter(({ descriptor }) => isOwnCaller(descriptor.caller, scope, ownApiKeyIds));
  }

  private async ownApiKeyIdsAmong(
    scope: WorkspaceSelection,
    waiters: DescribedWaiter[],
  ): Promise<Set<string>> {
    const callerApiKeyIds = waiters.flatMap(({ descriptor: { caller } }) =>
      caller.kind === 'api-key' ? [caller.apiKeyId] : [],
    );
    if (callerApiKeyIds.length === 0) {
      return new Set();
    }
    const rows = await this.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(and(selectedOwner(apiKeys.userId, scope), inArray(apiKeys.id, callerApiKeyIds)));
    return new Set(rows.map(({ id }) => id));
  }
}

function isOwnCaller(
  caller: WaitingCaller,
  scope: WorkspaceSelection,
  ownApiKeyIds: Set<string>,
): boolean {
  switch (caller.kind) {
    case 'api-key':
      return ownApiKeyIds.has(caller.apiKeyId);
    case 'playground':
      return scope.ids === 'all' || scope.ids.includes(caller.userId);
    case 'unidentified':
      return false;
  }
}
