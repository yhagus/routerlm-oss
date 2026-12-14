import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { readProfile } from '@/users/models/profile';
import { ShowProfileQuery } from '@/users/queries/impl/show-profile.query';

@QueryHandler(ShowProfileQuery)
export class ShowProfileHandler implements IQueryHandler<ShowProfileQuery> {
  constructor(@InjectDrizzle() private readonly db: Database) {}
  execute({ userId }: ShowProfileQuery) {
    return readProfile(this.db, userId);
  }
}
