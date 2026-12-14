import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import {
  ShowEmailSettingsQuery,
  ListEmailLogsQuery,
} from '@/mail/queries/impl/email-settings.queries';
import { EmailSettingsStore } from '@/mail/providers/email-settings-store';
import { DeliveryService } from '@/mail/providers/delivery.service';

@QueryHandler(ShowEmailSettingsQuery)
class ShowEmailSettingsHandler implements IQueryHandler<ShowEmailSettingsQuery> {
  constructor(private readonly settings: EmailSettingsStore) {}
  execute() {
    return this.settings.show();
  }
}

@QueryHandler(ListEmailLogsQuery)
class ListEmailLogsHandler implements IQueryHandler<ListEmailLogsQuery> {
  constructor(private readonly delivery: DeliveryService) {}
  execute() {
    return this.delivery.logs();
  }
}
export const QueryHandlers = [ShowEmailSettingsHandler, ListEmailLogsHandler];
