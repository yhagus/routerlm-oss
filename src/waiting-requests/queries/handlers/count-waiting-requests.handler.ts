import { Logger } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { WaitingRequestCount } from '@/waiting-requests/models/waiting-requests';
import { WorkspaceWaiters } from '@/waiting-requests/providers/workspace-waiters';
import { CountWaitingRequestsQuery } from '@/waiting-requests/queries/impl/count-waiting-requests.query';

@QueryHandler(CountWaitingRequestsQuery)
export class CountWaitingRequestsHandler implements IQueryHandler<CountWaitingRequestsQuery> {
  private readonly logger = new Logger(CountWaitingRequestsHandler.name);

  constructor(private readonly workspaceWaiters: WorkspaceWaiters) {}

  async execute({ ownerId }: CountWaitingRequestsQuery): Promise<WaitingRequestCount> {
    try {
      const waiters = await this.workspaceWaiters.of({
        ids: [ownerId],
        deleted: false,
        unknown: false,
      });
      return { available: true, count: waiters.length };
    } catch (error) {
      this.logger.warn(`Waiting Requests not counted: ${String(error)}`);
      return { available: false, count: 0 };
    }
  }
}
