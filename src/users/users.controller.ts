import { CurrentSession, CurrentUser, type SessionRecord } from '@nestjs/authentication';
import {
  Body,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { ChangeUserRoleCommand } from './commands/impl/change-user-role.command';
import { CreateUserCommand } from './commands/impl/create-user.command';
import { DeleteUserCommand } from './commands/impl/delete-user.command';
import { ResetPasswordCommand } from './commands/impl/reset-password.command';
import type { User } from './models/user';
import { ListUsersQuery } from './queries/impl/list-users.query';
import { type NewUserWithRole, newUserWithRoleSchema } from './schemas/new-user.schema';
import { type RoleChange, roleChangeSchema } from './schemas/role-change.schema';
import { type PasswordReset, passwordResetSchema } from './schemas/password-reset.schema';

@DashboardController('users')
@MaintainerOnly()
export class UsersController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  listUsers(): Promise<User[]> {
    return this.queryBus.execute(new ListUsersQuery());
  }

  @Post()
  createUser(
    @Body({ schema: newUserWithRoleSchema }) newUser: NewUserWithRole,
    @CurrentUser() creator: User,
  ): Promise<User> {
    return this.commandBus.execute(new CreateUserCommand(newUser, creator.id));
  }

  @Patch(':id')
  changeUserRole(
    @Param('id', ParseUUIDPipe) userId: string,
    @Body({ schema: roleChangeSchema }) change: RoleChange,
  ): Promise<User> {
    return this.commandBus.execute(new ChangeUserRoleCommand(userId, change.role));
  }

  @Put(':id/password')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetPassword(
    @Param('id', ParseUUIDPipe) userId: string,
    @Body({ schema: passwordResetSchema }) reset: PasswordReset,
    @CurrentSession() session: SessionRecord,
  ): Promise<void> {
    return this.commandBus.execute(new ResetPasswordCommand(userId, reset.password, session.id));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteUser(@Param('id', ParseUUIDPipe) userId: string): Promise<void> {
    return this.commandBus.execute(new DeleteUserCommand(userId));
  }
}
