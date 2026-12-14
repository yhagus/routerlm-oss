import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Mailer, MailEvents, SmtpTransport } from '@nestjs/mail';
import type { Delivery } from '@/mail/models/delivery';
import { emailContent } from '@/mail/models/email-content';
import { EmailSettingsStore } from './email-settings-store';

@Injectable()
export class SmtpSender {
  constructor(
    private readonly settings: EmailSettingsStore,
    private readonly events: MailEvents,
    private readonly modules: ModuleRef,
  ) {}

  async send(delivery: Delivery, token: string | null): Promise<void> {
    const config = await this.settings.read();
    if (!config.enabled) throw new Error('Email is disabled');
    const transport = new SmtpTransport({
      host: config.host,
      port: config.port,
      secure: config.encryption === 'tls',
      startTls: config.encryption === 'starttls' ? 'required' : 'never',
      auth: this.settings.credentials(config),
    });
    try {
      const mailer = new Mailer({ retry: false }, transport, this.events, this.modules);
      await mailer.send(emailContent(delivery, config, token));
    } finally {
      await transport.close();
    }
  }
}
