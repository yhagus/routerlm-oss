import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '@/db/schemas/relations';
import { updateProfile } from '@/users/models/profile';
import { UpdateProfileCommand } from '@/users/commands/impl/update-profile.command';

@CommandHandler(UpdateProfileCommand)
export class UpdateProfileHandler implements ICommandHandler<UpdateProfileCommand> {
  constructor(@InjectDrizzle() private readonly db: Database) {}
  execute({ userId, input }: UpdateProfileCommand) {
    return this.db.transaction((tx) => updateProfile(tx, userId, input));
  }
}
