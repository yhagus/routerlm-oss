import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { settings } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import {
  defaultEmailSettings,
  storedEmailSettingsSchema,
  type EmailSettings,
  type EmailSettingsView,
} from '@/mail/schemas/email-settings.schema';

const KEY = 'smtp';
const PURPOSE = 'smtp-password';

@Injectable()
export class EmailSettingsStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly cipher: ProviderKeyCipher,
  ) {}

  async read(connection: Database | Transaction = this.db): Promise<EmailSettings> {
    const [row] = await connection
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, KEY));
    return row ? storedEmailSettingsSchema.parse(row.value) : defaultEmailSettings;
  }

  async show(): Promise<EmailSettingsView> {
    return view(await this.read());
  }

  async write(input: EmailSettings): Promise<EmailSettingsView> {
    const current = await this.read();
    const value = { ...input, password: current.password };
    if (input.password !== undefined) {
      value.password = input.password ? this.cipher.encrypt(input.password, PURPOSE) : undefined;
    } else if (
      current.password &&
      (input.host !== current.host ||
        input.port !== current.port ||
        input.username !== current.username ||
        input.encryption !== current.encryption)
    ) {
      throw new BadRequestException(
        'Re-enter or clear the SMTP password when changing the connection',
      );
    }
    if (input.enabled && !!value.password !== !!input.username) {
      throw new BadRequestException('Provide both SMTP username and password, or leave both empty');
    }
    await this.db
      .insert(settings)
      .values({ key: KEY, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    return view(value);
  }

  credentials(config: EmailSettings) {
    if (!config.password) return undefined;
    return { user: config.username, pass: this.cipher.decrypt(config.password, PURPOSE) };
  }
}

function view({ password, ...rest }: EmailSettings): EmailSettingsView {
  return { ...rest, hasPassword: Boolean(password) };
}
