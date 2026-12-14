import { Query } from '@nestjs/cqrs';
import type { DirectoryUser } from '@/users/models/user';

export class ListUsersQuery extends Query<DirectoryUser[]> {}
