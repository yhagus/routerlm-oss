import { ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { users } from '@/db/schemas';
import { isLastMaintainer } from '@/users/models/last-maintainer';
import { lockUsers } from '@/users/models/lock-users';
import { type User, userColumns } from '@/users/models/user';
import { ChangeUserRoleCommand } from '@/users/commands/impl/change-user-role.command';

@CommandHandler(ChangeUserRoleCommand)
export class ChangeUserRoleHandler implements ICommandHandler<ChangeUserRoleCommand> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async execute({ userId, role }: ChangeUserRoleCommand): Promise<User> {
    return this.db.transaction(async (tx) => {
      await lockUsers(tx);
      const [target] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, userId));
      if (!target) {
        throw new NotFoundException('User not found');
      }
      if (role === 'tenant' && (await isLastMaintainer(tx, target))) {
        throw new ConflictException("The last Maintainer can't be demoted");
      }
      const [changed] = await tx
        .update(users)
        .set({ role })
        .where(eq(users.id, userId))
        .returning(userColumns);
      return changed;
    });
  }
}
