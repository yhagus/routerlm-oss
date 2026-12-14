import { index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { at, createdAt, id } from './columns';

export const mailDeliveries = pgTable(
  'mail_deliveries',
  {
    id: id(),
    kind: text('kind', { enum: ['invitation', 'reset', 'changed', 'test'] }).notNull(),
    targetId: uuid('target_id').notNull(),
    email: text('email').notNull(),
    language: text('language', { enum: ['en', 'id'] }).notNull(),
    status: text('status', { enum: ['queued', 'sent', 'failed'] })
      .notNull()
      .default('queued'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
    availableAt: at('available_at').notNull().defaultNow(),
    sentAt: at('sent_at'),
    expiresAt: at('expires_at'),
    tokenHash: text('token_hash').unique(),
    invalidatedAt: at('invalidated_at'),
    error: text('error'),
  },
  (table) => [
    index('mail_deliveries_target_idx').on(table.targetId, table.kind, table.createdAt),
    index('mail_deliveries_queue_idx').on(table.status, table.availableAt),
    index('mail_deliveries_created_idx').on(table.createdAt),
  ],
);
