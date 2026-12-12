import { Command } from '@nestjs/cqrs';
import type { UserRole } from '@/db/schemas';
import type { User } from '@/users/models/user';

export class ChangeUserRoleCommand extends Command<User> {
  constructor(
    readonly userId: string,
    readonly role: UserRole,
  ) {
    super();
  }
}
