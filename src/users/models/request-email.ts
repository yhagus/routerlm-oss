import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import { emailRequests } from '@/db/schemas';
import type { Transaction } from '@/db/schemas/relations';
import type { DeliveryService } from '@/mail/providers/delivery.service';

const HOUR = 3600000;
const COOLDOWN = 60000;

export async function requestEmail(
  tx: Transaction,
  delivery: DeliveryService,
  purpose: 'invitation' | 'reset' | 'forgot',
  target: { id: string; email: string; language: 'id' | 'en' },
) {
  if (!(await delivery.enabled(tx))) {
    if (purpose === 'forgot') return;
    throw new ServiceUnavailableException('Configure email delivery first');
  }
  const recipient = createHash('sha256').update(target.email).digest('hex');
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${recipient}))`);
  const start = new Date(Date.now() - HOUR);
  await tx.delete(emailRequests).where(lt(emailRequests.createdAt, start));
  const recent = await tx
    .select()
    .from(emailRequests)
    .where(and(eq(emailRequests.recipient, recipient), gt(emailRequests.createdAt, start)));
  const reset = purpose !== 'invitation';
  if (
    recent.filter((row) => row.purpose === purpose).length >= 5 ||
    recent.some(
      (row) =>
        (row.purpose !== 'invitation') === reset && row.createdAt.getTime() > Date.now() - COOLDOWN,
    )
  ) {
    if (purpose === 'forgot') return;
    throw new HttpException(
      'Please wait before requesting another email',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  await tx.insert(emailRequests).values({ recipient, purpose });
  await delivery.enqueue(
    tx,
    reset ? 'reset' : 'invitation',
    target.id,
    target.email,
    target.language,
  );
}
