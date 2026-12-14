import { PasswordHasher } from '@nestjs/authentication';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { users, invitations, userPreferences, mailDeliveries } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import { DeliveryService } from '@/mail/providers/delivery.service';
import { normalizeEmail, userColumns } from '@/users/models/user';
import { lockUsers } from '@/users/models/lock-users';
import { createProfile } from '@/users/models/profile';
import { requestEmail } from '@/users/models/request-email';
import type { CompanyInput } from '@/users/schemas/profile.schema';

const pending = and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt));

@Injectable()
export class InvitationsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly delivery: DeliveryService,
    private readonly hasher: PasswordHasher,
  ) {}
  async list() {
    const latest = this.db
      .select({ status: mailDeliveries.status })
      .from(mailDeliveries)
      .where(
        and(eq(mailDeliveries.targetId, invitations.id), eq(mailDeliveries.kind, 'invitation')),
      )
      .orderBy(desc(mailDeliveries.createdAt))
      .limit(1);
    return this.db
      .select({
        id: invitations.id,
        email: invitations.email,
        createdAt: invitations.createdAt,
        invitedBy: invitations.invitedBy,
        lastSentAt: invitations.lastSentAt,
        expiresAt: invitations.expiresAt,
        deliveryStatus: sql<string>`coalesce((${latest}),case when ${invitations.lastSentAt} is null then 'failed' else 'sent' end)`,
        status: sql<string>`case when ${invitations.expiresAt} <= now() then 'expired' else 'pending' end`,
      })
      .from(invitations)
      .where(pending)
      .orderBy(desc(invitations.createdAt));
  }
  async invite(address: string, invitedBy: string) {
    const email = normalizeEmail(address);
    await this.db.transaction(async (tx) => {
      await lockUsers(tx);
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email));
      if (existing) throw new ConflictException('A User with this email already exists');
      const [preferences] = await tx
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, invitedBy));
      const [created] = await tx
        .insert(invitations)
        .values({ email, invitedBy, language: preferences?.language ?? 'en' })
        .onConflictDoNothing()
        .returning();
      if (!created) throw new ConflictException('Use Resend Invitation for this email');
      await requestEmail(tx, this.delivery, 'invitation', created);
    });
  }
  async cancelForCreation(tx: Transaction, email: string, confirmed: boolean) {
    const [invite] = await tx
      .select()
      .from(invitations)
      .where(and(pending, eq(invitations.email, email)))
      .for('update');
    if (!invite) return;
    if (!confirmed && (!invite.expiresAt || invite.expiresAt > new Date()))
      throw new ConflictException('A pending invitation exists for this email');
    await this.close(tx, invite.id, 'revoked');
  }
  private async close(tx: Transaction, id: string, outcome: 'accepted' | 'revoked') {
    await tx
      .update(invitations)
      .set(outcome === 'accepted' ? { acceptedAt: new Date() } : { revokedAt: new Date() })
      .where(eq(invitations.id, id));
    await this.delivery.invalidate(tx, 'invitation', id);
  }
  async manage(id: string, action: 'resend' | 'revoke') {
    await this.db.transaction(async (tx) => {
      await lockUsers(tx);
      const [invite] = await tx
        .select()
        .from(invitations)
        .where(and(eq(invitations.id, id), pending))
        .for('update');
      if (!invite) throw new NotFoundException('Invitation not found');
      if (action === 'revoke') return this.close(tx, id, 'revoked');
      await requestEmail(tx, this.delivery, 'invitation', invite);
    });
  }
  private async resolve(tx: Transaction, token: string) {
    const id = await this.delivery.lookup(tx, 'invitation', token);
    const [invite] = await tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.id, id), pending));
    if (!invite) throw new BadRequestException('Invitation is no longer valid');
    return invite;
  }
  async preview(token: string) {
    return this.db.transaction(async (tx) => {
      const { email, language } = await this.resolve(tx, token);
      return { email, language };
    });
  }
  async accept(input: CompanyInput & { token: string; password: string }) {
    const passwordHash = await this.hasher.hash(input.password);
    return this.db.transaction(async (tx) => {
      await lockUsers(tx);
      const invite = await this.resolve(tx, input.token);
      const [user] = await tx
        .insert(users)
        .values({
          email: invite.email,
          role: 'tenant',
          createdById: invite.invitedBy,
          passwordHash,
        })
        .returning(userColumns);
      await createProfile(tx, user.id, { ...input, language: invite.language });
      await this.close(tx, invite.id, 'accepted');
      return user;
    });
  }
}
