import { MailModule } from '@/mail/mail.module';
import { ProfileController } from './profile.controller';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './providers/invitations.service';
import { Module } from '@nestjs/common';
import { SnapshotModule } from '@/snapshot/snapshot.module';
import { CommandHandlers } from './commands/handlers';
import { QueryHandlers } from './queries/handlers';
import { UsersController } from './users.controller';

@Module({
  imports: [SnapshotModule, MailModule],
  controllers: [UsersController, ProfileController, InvitationsController],
  exports: [InvitationsService, MailModule],
  providers: [InvitationsService, ...CommandHandlers, ...QueryHandlers],
})
export class UsersModule {}
