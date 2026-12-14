import { profileSchema } from './profile.schema';
import { z } from 'zod';
import { USER_ROLES } from '@/db/schemas';
import { passwordSchema } from './password.schema';

export const newUserSchema = profileSchema.extend({
  email: z.string().trim().max(254).pipe(z.email()),
  password: passwordSchema,
});
export type NewUser = z.infer<typeof newUserSchema>;

export const newUserWithRoleSchema = newUserSchema.extend({
  cancelInvitation: z.boolean().optional(),
  role: z.enum(USER_ROLES).optional(),
});
export type NewUserWithRole = z.infer<typeof newUserWithRoleSchema>;
