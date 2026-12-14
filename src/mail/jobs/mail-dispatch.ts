import { randomBytes } from 'node:crypto';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Interval } from '@nestjs/schedule';
import { InjectDrizzle } from '@nestjs/drizzle';
import { MailError, MailTimeoutError, MailConnectionError } from '@nestjs/mail';
import type { Job, Queue } from 'bullmq';
import { and, asc, eq, isNotNull, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { invitations, mailDeliveries as mail } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { BackgroundWork } from '@/libs/providers/background-work';
import { DAY_MS, HOUR_MS, type Delivery, tokenHash } from '@/mail/models/delivery';
import { lockTarget } from '@/mail/providers/delivery.service';
import { SmtpSender } from '@/mail/providers/smtp-sender';
import { MAIL_QUEUE } from '@/queue/models/queue-names';

const SEND = 'send';
const REMOVE = { removeOnComplete: true, removeOnFail: true };
const MAX_ATTEMPTS = 3;
const LEASE_MS = 60_000;

@Processor(MAIL_QUEUE, { concurrency: 4 })
export class MailDispatch extends WorkerHost {
  private dispatching = false;

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(MAIL_QUEUE) private readonly queue: Queue,
    private readonly sender: SmtpSender,
    private readonly background: BackgroundWork,
  ) {
    super();
  }

  @Interval(HOUR_MS)
  async cleanup(): Promise<void> {
    await this.db.delete(mail).where(lt(mail.createdAt, new Date(Date.now() - 30 * DAY_MS)));
  }

  @Interval(3000)
  async dispatch(): Promise<void> {
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      const due = await this.db
        .select({ id: mail.id })
        .from(mail)
        .where(and(eq(mail.status, 'queued'), lte(mail.availableAt, new Date())))
        .orderBy(asc(mail.availableAt))
        .limit(100);
      if (due.length)
        await this.queue.addBulk(
          due.map(({ id }) => ({ name: SEND, data: { id }, opts: { ...REMOVE, jobId: id } })),
        );
    } finally {
      this.dispatching = false;
    }
  }

  async process(job: Job<{ id: string }>): Promise<void> {
    await this.background.track(this.deliver(job.data.id));
  }

  private async deliver(id: string): Promise<void> {
    const [row] = await this.db
      .update(mail)
      .set({ availableAt: new Date(Date.now() + LEASE_MS), attempts: sql`${mail.attempts} + 1` })
      .where(
        and(
          eq(mail.id, id),
          eq(mail.status, 'queued'),
          isNull(mail.invalidatedAt),
          lte(mail.availableAt, new Date()),
          lt(mail.attempts, MAX_ATTEMPTS),
        ),
      )
      .returning();
    if (!row) {
      await this.db
        .update(mail)
        .set({ status: 'failed', error: 'Worker interrupted' })
        .where(
          and(
            eq(mail.id, id),
            eq(mail.status, 'queued'),
            lte(mail.availableAt, new Date()),
            eq(mail.attempts, MAX_ATTEMPTS),
          ),
        );
      return;
    }
    const token =
      row.kind === 'invitation' || row.kind === 'reset'
        ? randomBytes(32).toString('base64url')
        : null;
    try {
      await this.sender.send(row, token);
    } catch (error) {
      await this.db
        .update(mail)
        .set({
          status: row.attempts >= MAX_ATTEMPTS ? 'failed' : 'queued',
          availableAt: new Date(Date.now() + 5000 * 2 ** (row.attempts - 1)),
          error: describe(error),
        })
        .where(currentAttempt(row));
      return;
    }
    await this.markSent(row, token);
  }

  private async markSent(row: Delivery, token: string | null) {
    await this.db.transaction(async (tx) => {
      if (row.kind === 'invitation' || row.kind === 'reset')
        await lockTarget(tx, row.kind, row.targetId);
      const sentAt = new Date();
      const ttl = row.kind === 'invitation' ? 7 * DAY_MS : HOUR_MS / 2;
      const expiresAt = token ? new Date(sentAt.getTime() + ttl) : null;
      const [sent] = await tx
        .update(mail)
        .set({
          status: 'sent',
          sentAt,
          expiresAt,
          tokenHash: token ? tokenHash(token) : null,
          error: null,
        })
        .where(currentAttempt(row))
        .returning({ id: mail.id });
      if (!sent || !token) return;
      await tx
        .update(mail)
        .set({ tokenHash: null, invalidatedAt: sentAt })
        .where(
          and(
            eq(mail.kind, row.kind),
            eq(mail.targetId, row.targetId),
            ne(mail.id, row.id),
            isNotNull(mail.tokenHash),
          ),
        );
      if (row.kind === 'invitation') {
        await tx
          .update(invitations)
          .set({ lastSentAt: sentAt, expiresAt })
          .where(eq(invitations.id, row.targetId));
      }
    });
  }
}

function currentAttempt(row: Delivery) {
  return and(
    eq(mail.id, row.id),
    eq(mail.attempts, row.attempts),
    eq(mail.status, 'queued'),
    isNull(mail.invalidatedAt),
  );
}

function describe(error: unknown): string {
  if (error instanceof MailTimeoutError) return 'SMTP timeout';
  if (error instanceof MailConnectionError) return 'SMTP connection failed';
  if (error instanceof MailError && error.code) return 'SMTP error ' + error.code;
  return 'Delivery failed. Check email settings.';
}
