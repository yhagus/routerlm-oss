import { Query } from '@nestjs/cqrs';
import type { EmailSettingsView } from '@/mail/schemas/email-settings.schema';
import type { EmailLog } from '@/mail/models/delivery';

export class ShowEmailSettingsQuery extends Query<EmailSettingsView> {}
export class ListEmailLogsQuery extends Query<EmailLog[]> {}
