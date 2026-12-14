import { CurrentUser } from '@nestjs/authentication';
import { Body, Get, Put, Post, Param, ParseUUIDPipe, HttpCode, HttpStatus } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import type { User } from '@/users/models/user';
import {
  SaveEmailSettingsCommand,
  SendTestEmailCommand,
  RetryNotificationCommand,
} from './commands/impl/email-settings.commands';
import { ShowEmailSettingsQuery, ListEmailLogsQuery } from './queries/impl/email-settings.queries';
import { emailSettingsSchema, type EmailSettings } from './schemas/email-settings.schema';

@DashboardController('mail')
@MaintainerOnly()
export class MailController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @Get('settings')
  show() {
    return this.queries.execute(new ShowEmailSettingsQuery());
  }
  @Put('settings')
  save(@Body({ schema: emailSettingsSchema }) input: EmailSettings) {
    return this.commands.execute(new SaveEmailSettingsCommand(input));
  }
  @Get('logs')
  logs() {
    return this.queries.execute(new ListEmailLogsQuery());
  }
  @Post('test')
  @HttpCode(HttpStatus.NO_CONTENT)
  test(@CurrentUser() user: User) {
    return this.commands.execute(new SendTestEmailCommand(user));
  }
  @Post('logs/:id/retry')
  @HttpCode(HttpStatus.NO_CONTENT)
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.commands.execute(new RetryNotificationCommand(id));
  }
}
