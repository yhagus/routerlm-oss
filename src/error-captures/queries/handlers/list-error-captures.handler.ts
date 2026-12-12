import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { count, desc, eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { attempts, errorCaptures, usageLogs } from '@/db/schemas';
import type { ErrorCapturePage } from '@/error-captures/models/error-capture';
import { whereErrorCaptureFilter } from '@/error-captures/models/error-capture-filters';
import { selectSummaryRows, summaryOf } from '@/error-captures/models/error-capture-summaries';
import { ListErrorCapturesQuery } from '@/error-captures/queries/impl/list-error-captures.query';

@QueryHandler(ListErrorCapturesQuery)
export class ListErrorCapturesHandler implements IQueryHandler<ListErrorCapturesQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ ownerId, pageQuery }: ListErrorCapturesQuery): Promise<ErrorCapturePage> {
    const where = whereErrorCaptureFilter(ownerId, pageQuery);
    const [rows, [{ total }]] = await Promise.all([
      selectSummaryRows(this.db)
        .where(where)
        .orderBy(desc(errorCaptures.createdAt), desc(errorCaptures.id))
        .limit(pageQuery.pageSize)
        .offset((pageQuery.page - 1) * pageQuery.pageSize),
      this.db
        .select({ total: count() })
        .from(errorCaptures)
        .innerJoin(usageLogs, eq(usageLogs.id, errorCaptures.usageLogId))
        .leftJoin(attempts, eq(attempts.id, errorCaptures.attemptId))
        .where(where),
    ]);
    return {
      items: rows.map(summaryOf),
      total,
      page: pageQuery.page,
      pageSize: pageQuery.pageSize,
    };
  }
}
