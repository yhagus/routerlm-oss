import { PasswordHasher } from '@nestjs/authentication';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, ne } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { sessions, users, userPreferences } from '@/db/schemas';
import { DeliveryService } from '@/mail/providers/delivery.service';
import { ResetPasswordCommand } from '@/users/commands/impl/reset-password.command';
import { normalizeEmail } from '@/users/models/user';
import { requestEmail } from '@/users/models/request-email';

@CommandHandler(ResetPasswordCommand)
export class ResetPasswordHandler implements ICommandHandler<ResetPasswordCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly hasher: PasswordHasher,
    private readonly delivery: DeliveryService,
  ) {}
  async execute({ action }: ResetPasswordCommand) {
    await this.db.transaction(async (tx) => {
      const match =
        'email' in action
          ? eq(users.email, normalizeEmail(action.email))
          : eq(
              users.id,
              action.kind === 'reset'
                ? await this.delivery.lookup(tx, 'reset', action.token)
                : action.userId,
            );
      const [user] = await tx.select().from(users).where(match).for('update');
      if (!user) {
        if (action.kind === 'forgot') return;
        throw new NotFoundException('User not found');
      }
      const [preferences] = await tx
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, user.id));
      const language = preferences?.language ?? 'en';
      if (action.kind === 'forgot' || action.kind === 'request') {
        return requestEmail(tx, this.delivery, action.kind === 'forgot' ? 'forgot' : 'reset', {
          id: user.id,
          email: user.email,
          language,
        });
      }
      if (action.kind === 'change') {
        if (!(await this.hasher.verify(action.currentPassword, user.passwordHash)))
          throw new BadRequestException('Current password is incorrect');
        if (action.currentPassword === action.password)
          throw new BadRequestException('Choose a different password');
      }
      const passwordHash = await this.hasher.hash(action.password);
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx
        .update(userPreferences)
        .set({ mustChangePassword: false })
        .where(eq(userPreferences.userId, user.id));
      await tx
        .delete(sessions)
        .where(
          and(
            eq(sessions.userId, user.id),
            action.kind === 'change' ? ne(sessions.id, action.sessionId) : undefined,
          ),
        );
      await this.delivery.invalidate(tx, 'reset', user.id);
      if (await this.delivery.enabled(tx))
        await this.delivery.enqueue(tx, 'changed', user.id, user.email, language);
    });
  }
}
