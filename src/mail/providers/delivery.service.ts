import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { invitations, mailDeliveries as mail, users, userPreferences } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import {
  type Delivery,
  type LinkKind,
  type EmailLog,
  tokenHash,
  HOUR_MS,
  DAY_MS,
} from '@/mail/models/delivery';
import type { User } from '@/users/models/user';
import { EmailSettingsStore } from './email-settings-store';

@Injectable()
export class DeliveryService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settings: EmailSettingsStore,
  ) {}

  async enabled(tx?: Transaction): Promise<boolean> {
    return (await this.settings.read(tx)).enabled;
  }

  async enqueue(
    tx: Transaction,
    kind: Delivery['kind'],
    targetId: string,
    email: string,
    language: Delivery['language'],
  ): Promise<void> {
    if (kind === 'invitation' || kind === 'reset') {
      await tx
        .update(mail)
        .set({ invalidatedAt: new Date(), status: 'failed', error: 'Superseded' })
        .where(and(eq(mail.targetId, targetId), eq(mail.kind, kind), eq(mail.status, 'queued')));
    }
    await tx.insert(mail).values({ kind, targetId, email, language });
  }

  async invalidate(tx: Transaction, kind: LinkKind, targetId: string): Promise<void> {
    const target = and(
      eq(mail.targetId, targetId),
      eq(mail.kind, kind),
      isNull(mail.invalidatedAt),
    );
    const invalidatedAt = new Date();
    await tx
      .update(mail)
      .set({ invalidatedAt, status: 'failed', error: 'Cancelled' })
      .where(and(target, eq(mail.status, 'queued')));
    await tx.update(mail).set({ invalidatedAt, tokenHash: null }).where(target);
  }

  async lookup(tx: Transaction, kind: LinkKind, token: string): Promise<string> {
    const matches = and(
      eq(mail.tokenHash, tokenHash(token)),
      eq(mail.kind, kind),
      eq(mail.status, 'sent'),
      isNull(mail.invalidatedAt),
    );
    const [candidate] = await tx.select({ targetId: mail.targetId }).from(mail).where(matches);
    if (!candidate) throw new BadRequestException('Invalid or expired link');
    await lockTarget(tx, kind, candidate.targetId);
    const [row] = await tx
      .select({ targetId: mail.targetId })
      .from(mail)
      .where(and(matches, gt(mail.expiresAt, new Date())))
      .for('update');
    if (!row) throw new BadRequestException('Invalid or expired link');
    return row.targetId;
  }

  async test(user: User): Promise<void> {
    if (!(await this.enabled())) throw new ServiceUnavailableException('Email is disabled');
    await this.db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
      const [result] = await tx
        .select({ total: count() })
        .from(mail)
        .where(
          and(
            eq(mail.kind, 'test'),
            eq(mail.targetId, user.id),
            gt(mail.createdAt, new Date(Date.now() - HOUR_MS)),
          ),
        );
      if (result.total >= 5)
        throw new HttpException('Test email limit reached', HttpStatus.TOO_MANY_REQUESTS);
      const [prefs] = await tx
        .select({ language: userPreferences.language })
        .from(userPreferences)
        .where(eq(userPreferences.userId, user.id));
      await this.enqueue(tx, 'test', user.id, user.email, prefs?.language ?? 'en');
    });
  }

  async retryNotification(id: string): Promise<void> {
    if (!(await this.enabled())) throw new ServiceUnavailableException('Email is disabled');
    const updated = await this.db
      .update(mail)
      .set({ status: 'queued', attempts: 0, error: null, availableAt: new Date() })
      .where(
        and(
          eq(mail.id, id),
          eq(mail.kind, 'changed'),
          eq(mail.status, 'failed'),
          isNull(mail.invalidatedAt),
        ),
      )
      .returning({ id: mail.id });
    if (!updated.length)
      throw new NotFoundException('Failed password change notification not found');
  }

  async logs(): Promise<EmailLog[]> {
    return this.db
      .select({
        id: mail.id,
        kind: mail.kind,
        email: mail.email,
        status: mail.status,
        attempts: mail.attempts,
        createdAt: mail.createdAt,
        sentAt: mail.sentAt,
        error: mail.error,
      })
      .from(mail)
      .where(gt(mail.createdAt, new Date(Date.now() - 30 * DAY_MS)))
      .orderBy(desc(mail.createdAt));
  }
}

export async function lockTarget(tx: Transaction, kind: LinkKind, targetId: string) {
  if (kind === 'invitation') {
    await tx
      .select({ id: invitations.id })
      .from(invitations)
      .where(eq(invitations.id, targetId))
      .for('update');
  } else {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, targetId)).for('update');
  }
}
