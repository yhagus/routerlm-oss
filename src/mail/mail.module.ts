import { Module } from '@nestjs/common';
import { providerKeyCipherProvider } from '@/upstream/providers/provider-key-cipher';
import { CommandHandlers } from './commands/handlers';
import { QueryHandlers } from './queries/handlers';
import { DeliveryService } from './providers/delivery.service';
import { EmailSettingsStore } from './providers/email-settings-store';
import { MailController } from './mail.controller';

@Module({
  controllers: [MailController],
  providers: [
    providerKeyCipherProvider,
    EmailSettingsStore,
    DeliveryService,
    ...CommandHandlers,
    ...QueryHandlers,
  ],
  exports: [DeliveryService],
})
export class MailModule {}
