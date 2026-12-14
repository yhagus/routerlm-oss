import { MarkUpdatesSeenCommand } from './commands/impl/mark-updates-seen.command';
import { seenVersionSchema, type SeenVersion } from './schemas/seen-version.schema';
import { BrandLogoUpload } from '@/users/decorators/brand-logo.decorator';
import { CurrentSession, CurrentUser, type SessionRecord } from '@nestjs/authentication';
import { Body, Get, HttpCode, Post, Put } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { DuringOnboarding } from '@/auth/providers/onboarding.guard';
import { ResetPasswordCommand } from './commands/impl/reset-password.command';
import { UpdateProfileCommand } from './commands/impl/update-profile.command';
import { ShowProfileQuery } from './queries/impl/show-profile.query';
import type { User } from './models/user';
import { profileSchema, type ProfileInput } from './schemas/profile.schema';
import { passwordChangeSchema, type PasswordChange } from './schemas/password-reset.schema';

@DashboardController('profile')
@DuringOnboarding()
export class ProfileController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @Get()
  read(@CurrentUser() user: User) {
    return this.queries.execute(new ShowProfileQuery(user.id));
  }
  @Put()
  @BrandLogoUpload()
  save(@CurrentUser() user: User, @Body({ schema: profileSchema }) input: ProfileInput) {
    return this.commands.execute(new UpdateProfileCommand(user.id, input));
  }
  @Put('last-seen-version')
  markSeen(@CurrentUser() user: User, @Body({ schema: seenVersionSchema }) input: SeenVersion) {
    return this.commands.execute(new MarkUpdatesSeenCommand(user.id, input.version));
  }
  @Post('password')
  @HttpCode(204)
  change(
    @CurrentUser() user: User,
    @CurrentSession() session: SessionRecord,
    @Body({ schema: passwordChangeSchema }) input: PasswordChange,
  ) {
    return this.commands.execute(
      new ResetPasswordCommand({
        ...input,
        kind: 'change',
        userId: user.id,
        sessionId: session.id,
      }),
    );
  }
}
