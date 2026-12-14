import { sql } from 'drizzle-orm';
import { boolean, uniqueIndex, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { users } from './access';
import { at, createdAt, id } from './columns';

const owner = () =>
  uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' });

export const brandSlugs = pgTable('brand_slugs', { slug: text('slug').primaryKey() });

export const companies = pgTable('companies', {
  userId: owner(),
  brandName: text('brand_name').notNull(),
  brandLogo: text('brand_logo'),
  brandSlug: text('brand_slug')
    .unique()
    .references(() => brandSlugs.slug),
});

export const userPreferences = pgTable('user_preferences', {
  userId: owner(),
  language: text('language', { enum: ['en', 'id'] })
    .notNull()
    .default('en'),
  lastSeenVersion: text('last_seen_version'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
});

export const invitations = pgTable(
  'user_invitations',
  {
    id: id(),
    email: text('email').notNull(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    language: text('language', { enum: ['en', 'id'] }).notNull(),
    lastSentAt: at('last_sent_at'),
    expiresAt: at('expires_at'),
    createdAt: createdAt(),
    acceptedAt: at('accepted_at'),
    revokedAt: at('revoked_at'),
  },
  (t) => [
    uniqueIndex('one_open_invitation')
      .on(t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
  ],
);
export const emailRequests = pgTable(
  'email_requests',
  {
    id: id(),
    recipient: text('recipient').notNull(),
    purpose: text('purpose').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('email_requests_time_idx').on(t.createdAt)],
);
