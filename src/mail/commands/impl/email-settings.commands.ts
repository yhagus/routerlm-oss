import { Command } from '@nestjs/cqrs';
import type { EmailSettings, EmailSettingsView } from '@/mail/schemas/email-settings.schema';
import type { User } from '@/users/models/user';

export class SaveEmailSettingsCommand extends Command<EmailSettingsView> {
  constructor(readonly input: EmailSettings) {
    super();
  }
}

export class SendTestEmailCommand extends Command<void> {
  constructor(readonly user: User) {
    super();
  }
}

export class RetryNotificationCommand extends Command<void> {
  constructor(readonly id: string) {
    super();
  }
}
