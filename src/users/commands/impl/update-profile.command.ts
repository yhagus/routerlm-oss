import { Command } from '@nestjs/cqrs';
import type { Profile } from '@/users/models/profile';
import type { ProfileInput } from '@/users/schemas/profile.schema';

export class UpdateProfileCommand extends Command<Profile> {
  constructor(
    readonly userId: string,
    readonly input: ProfileInput,
  ) {
    super();
  }
}
