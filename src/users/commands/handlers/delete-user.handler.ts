import { DeliveryService } from '@/mail/providers/delivery.service';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { users } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { isLastMaintainer } from '@/users/models/last-maintainer';
import { lockUsers } from '@/users/models/lock-users';
import { DeleteUserCommand } from '@/users/commands/impl/delete-user.command';

@CommandHandler(DeleteUserCommand)
export class DeleteUserHandler implements ICommandHandler<DeleteUserCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly delivery: DeliveryService,
    private readonly snapshot: SnapshotService,
  ) {}

  async execute({ userId }: DeleteUserCommand): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lockUsers(tx);
      const [target] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, userId));
      if (!target) {
        throw new NotFoundException('User not found');
      }
      if (await isLastMaintainer(tx, target)) {
        throw new ConflictException("The last Maintainer can't be deleted");
      }
      await this.delivery.invalidate(tx, 'reset', userId);
      await tx.delete(users).where(eq(users.id, userId));
    });
    await this.snapshot.changed();
  }
}
