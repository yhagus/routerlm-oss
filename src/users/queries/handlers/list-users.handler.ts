import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, eq, sql } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { users, companies } from '@/db/schemas';
import { type DirectoryUser, userColumns } from '@/users/models/user';
import { ListUsersQuery } from '@/users/queries/impl/list-users.query';

@QueryHandler(ListUsersQuery)
export class ListUsersHandler implements IQueryHandler<ListUsersQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  execute(): Promise<DirectoryUser[]> {
    return this.db
      .select({
        ...userColumns,
        brandName: sql<string>`coalesce(${companies.brandName},split_part(${users.email},'@',1))`,
        brandSlug: companies.brandSlug,
        brandLogo: companies.brandLogo,
      })
      .from(users)
      .leftJoin(companies, eq(companies.userId, users.id))
      .orderBy(asc(users.createdAt));
  }
}
