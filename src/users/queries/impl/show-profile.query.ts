import { Query } from '@nestjs/cqrs';
import type { Profile } from '@/users/models/profile';

export class ShowProfileQuery extends Query<Profile> {
  constructor(readonly userId: string) {
    super();
  }
}
