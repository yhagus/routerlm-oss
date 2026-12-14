import { html, type MailSendOptions } from '@nestjs/mail';
import type { EmailSettings } from '@/mail/schemas/email-settings.schema';
import type { Delivery } from './delivery';

function copy(delivery: Delivery) {
  const indonesian = delivery.language === 'id';
  switch (delivery.kind) {
    case 'invitation':
      return indonesian
        ? {
            subject: 'Undangan ke RouterLM',
            body: 'Lengkapi profil perusahaan dan buat kata sandi. Tautan ini berlaku selama 7 hari.',
            action: 'Lengkapi Profil',
          }
        : {
            subject: 'Your RouterLM invitation',
            body: 'Complete your company profile and choose a password. This link expires in 7 days.',
            action: 'Complete Setup',
          };
    case 'reset':
      return indonesian
        ? {
            subject: 'Atur ulang kata sandi RouterLM',
            body: 'Tautan ini berlaku selama 30 menit. Abaikan email ini jika Anda tidak meminta perubahan.',
            action: 'Buat Kata Sandi Baru',
          }
        : {
            subject: 'Reset your RouterLM password',
            body: 'This link expires in 30 minutes. Ignore this email if you did not request a change.',
            action: 'Set New Password',
          };
    case 'changed': {
      const time = delivery.createdAt.toISOString();
      return indonesian
        ? {
            subject: 'Kata sandi Anda telah diubah',
            body: `Kata sandi RouterLM Anda diubah pada ${time}. Jika Anda tidak melakukan perubahan ini, segera hubungi Maintainer.`,
          }
        : {
            subject: 'Your password has been changed',
            body: `Your RouterLM password changed at ${time}. If you did not make this change, contact a Maintainer immediately.`,
          };
    }
    case 'test':
      return indonesian
        ? {
            subject: 'Uji email RouterLM',
            body: 'Pengaturan SMTP Anda berhasil mengirim email ini.',
          }
        : {
            subject: 'RouterLM test email',
            body: 'RouterLM sent this message using your SMTP settings.',
          };
  }
}

export function emailContent(
  delivery: Delivery,
  config: EmailSettings,
  token: string | null,
): MailSendOptions {
  const { subject, body, action } = copy(delivery);
  const route = delivery.kind === 'invitation' ? 'accept-invitation' : 'reset-password';
  const link = new URL(config.dashboardUrl.replace(/\/$/, '') + '/' + route);
  if (token) link.searchParams.set('token', token);
  if (delivery.language === 'id') link.searchParams.set('lang', 'id');
  const button =
    action &&
    token &&
    html`<p>
      <a
        href="${link.href}"
        style="display:inline-block;padding:12px 18px;background:#202020;color:white;border-radius:6px;text-decoration:none"
        >${action}</a
      >
    </p>`;
  return {
    from: { name: config.senderName, address: config.senderEmail },
    to: delivery.email,
    subject,
    html: html`<main style="font-family:system-ui,sans-serif;max-width:560px;margin:32px auto">
      <strong>RouterLM</strong>
      <h1>${subject}</h1>
      <p>${body}</p>
      ${button}
    </main>`,
    text:
      action && token
        ? `${subject}\n\n${body}\n\n${action}: ${link.href}`
        : `${subject}\n\n${body}`,
    idempotencyKey: delivery.id,
    signal: AbortSignal.timeout(20000),
  };
}
