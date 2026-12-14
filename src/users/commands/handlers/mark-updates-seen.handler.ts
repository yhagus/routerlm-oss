import { NotFoundException } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { compareVersions } from 'compare-versions';
import { eq } from 'drizzle-orm';
import { userPreferences } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { MarkUpdatesSeenCommand } from '@/users/commands/impl/mark-updates-seen.command';

@CommandHandler(MarkUpdatesSeenCommand)
export class MarkUpdatesSeenHandler implements ICommandHandler<MarkUpdatesSeenCommand> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  execute({ userId, version }: MarkUpdatesSeenCommand) {
    return this.db.transaction(async (tx) => {
      const owner = eq(userPreferences.userId, userId);
      const [preferences] = await tx.select().from(userPreferences).where(owner).for('update');
      if (!preferences) throw new NotFoundException('Profile not found');
      const { lastSeenVersion } = preferences;
      if (lastSeenVersion && compareVersions(lastSeenVersion, version) >= 0)
        return { lastSeenVersion };
      await tx.update(userPreferences).set({ lastSeenVersion: version }).where(owner);
      return { lastSeenVersion: version };
    });
  }
}
