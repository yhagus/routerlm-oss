import { createHash } from 'node:crypto';
import type { mailDeliveries } from '@/db/schemas';

export type Delivery = typeof mailDeliveries.$inferSelect;
export type LinkKind = 'invitation' | 'reset';
export type EmailLog = Pick<
  Delivery,
  'id' | 'kind' | 'email' | 'status' | 'attempts' | 'createdAt' | 'sentAt' | 'error'
>;

export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
