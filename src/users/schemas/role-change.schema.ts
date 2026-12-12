import { z } from 'zod';
import { USER_ROLES } from '@/db/schemas';

export const roleChangeSchema = z.object({ role: z.enum(USER_ROLES) });
export type RoleChange = z.infer<typeof roleChangeSchema>;
