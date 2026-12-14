import { z } from 'zod';
import { passwordSchema } from './password.schema';
import { companySchema } from './profile.schema';

export const tokenSchema = z.string().min(1).max(512);
export const passwordResetSchema = z.object({ token: tokenSchema, password: passwordSchema });
export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  password: passwordSchema,
});
export const acceptanceSchema = companySchema.extend(passwordResetSchema.shape);
export type PasswordReset = z.infer<typeof passwordResetSchema>;
export type PasswordChange = z.infer<typeof passwordChangeSchema>;
export type Acceptance = z.infer<typeof acceptanceSchema>;
