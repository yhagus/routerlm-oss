import { incompleteProfile } from './onboarding.guard';
import {
  AuthenticationStorage,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, lt } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { sessions, users, companies, userPreferences } from '@/db/schemas';
import { userColumns } from '@/users/models/user';

type SessionRow = typeof sessions.$inferSelect;

@Injectable()
export class DrizzleSessionStore implements SessionStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const [row] = await this.db
      .select({
        session: sessions,
        user: userColumns,
        slug: companies.brandSlug,
        companyId: companies.userId,
        mustChange: userPreferences.mustChangePassword,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(companies, eq(companies.userId, users.id))
      .leftJoin(userPreferences, eq(userPreferences.userId, users.id))
      .where(eq(sessions.id, id));
    if (!row) {
      return undefined;
    }
    if (!row.companyId || row.mustChange === null) {
      await this.db.transaction(async (tx) => {
        await tx
          .insert(companies)
          .values({ userId: row.user.id, brandName: row.user.email.split('@')[0] })
          .onConflictDoNothing();
        await tx.insert(userPreferences).values({ userId: row.user.id }).onConflictDoNothing();
      });
    }
    if (row.mustChange || !row.slug)
      Object.defineProperty(row.user, incompleteProfile, { value: true });
    return { ...toSessionRecord(row.session), extra: { user: row.user } };
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, record.createdAt));
    await this.db.insert(sessions).values({
      id: record.id,
      userId: record.userId,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      lastActiveAt: record.lastActiveAt,
      mfa: record.mfa,
      metadata: record.metadata,
    });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.db
      .update(sessions)
      .set({ lastActiveAt })
      .where(and(eq(sessions.id, id), lt(sessions.lastActiveAt, lastActiveAt)));
  }

  async deleteSession(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(sessions)
      .where(eq(sessions.id, id))
      .returning({ id: sessions.id });
    return deleted.length > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.db.select().from(sessions).where(eq(sessions.userId, userId));
    return rows.map(toSessionRecord);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }
}

function toSessionRecord(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    lastActiveAt: row.lastActiveAt,
    mfa: row.mfa ?? undefined,
    metadata: row.metadata ?? undefined,
  };
}
