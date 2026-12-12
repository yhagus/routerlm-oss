import { z } from 'zod';
import { USER_ROLES } from '@/db/schemas';
import { passwordSchema } from './password.schema';

export const newUserSchema = z.object({
  email: z.string().trim().pipe(z.email()),
  password: passwordSchema,
});
export type NewUser = z.infer<typeof newUserSchema>;

export const newUserWithRoleSchema = newUserSchema.extend({
  role: z.enum(USER_ROLES).optional(),
});
export type NewUserWithRole = z.infer<typeof newUserWithRoleSchema>;
