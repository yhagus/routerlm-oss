import { z } from 'zod';

const settingsFields = z.object({
  enabled: z.boolean(),
  host: z
    .string()
    .trim()
    .max(255)
    .regex(/^[a-zA-Z0-9.:[\]-]*$/),
  port: z.number().int().min(1).max(65535),
  encryption: z.enum(['starttls', 'tls', 'none']),
  username: z.string().trim().max(320),

  senderName: z
    .string()
    .trim()
    .max(128)
    .regex(/^[^\r\n]*$/),
  senderEmail: z.union([z.literal(''), z.email()]),
  dashboardUrl: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .max(2048)
      .refine((value) => {
        if (!URL.canParse(value)) return false;
        const url = new URL(value);
        return (
          ['https:', 'http:'].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash
        );
      }),
  ]),
});

function settingsSchema(maxPasswordLength: number) {
  return settingsFields
    .extend({ password: z.string().max(maxPasswordLength).optional() })
    .refine(
      (input) =>
        !input.enabled ||
        !!(input.host && input.senderEmail && input.senderName && input.dashboardUrl),
      'Complete the SMTP settings before enabling email',
    );
}
export const emailSettingsSchema = settingsSchema(4096);
export const storedEmailSettingsSchema = settingsSchema(24_576);

export type EmailSettings = z.infer<typeof emailSettingsSchema>;
export type EmailSettingsView = Omit<EmailSettings, 'password'> & { hasPassword: boolean };

export const defaultEmailSettings: EmailSettings = {
  enabled: false,
  host: '',
  port: 587,
  encryption: 'starttls',
  username: '',
  senderName: 'RouterLM',
  senderEmail: '',
  dashboardUrl: '',
};
