import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  SaveEmailSettingsCommand,
  SendTestEmailCommand,
  RetryNotificationCommand,
} from '@/mail/commands/impl/email-settings.commands';
import { EmailSettingsStore } from '@/mail/providers/email-settings-store';
import { DeliveryService } from '@/mail/providers/delivery.service';

@CommandHandler(SaveEmailSettingsCommand)
class SaveEmailSettingsHandler implements ICommandHandler<SaveEmailSettingsCommand> {
  constructor(private readonly settings: EmailSettingsStore) {}
  execute({ input }: SaveEmailSettingsCommand) {
    return this.settings.write(input);
  }
}

@CommandHandler(SendTestEmailCommand)
class SendTestEmailHandler implements ICommandHandler<SendTestEmailCommand> {
  constructor(private readonly delivery: DeliveryService) {}
  execute({ user }: SendTestEmailCommand) {
    return this.delivery.test(user);
  }
}

@CommandHandler(RetryNotificationCommand)
class RetryNotificationHandler implements ICommandHandler<RetryNotificationCommand> {
  constructor(private readonly delivery: DeliveryService) {}
  execute({ id }: RetryNotificationCommand) {
    return this.delivery.retryNotification(id);
  }
}
export const CommandHandlers = [
  SaveEmailSettingsHandler,
  SendTestEmailHandler,
  RetryNotificationHandler,
];
