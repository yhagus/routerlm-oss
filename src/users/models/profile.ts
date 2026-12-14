import { GATEWAY_VERSION } from '@/libs/models/gateway-version';
import { randomUUID } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { brandSlugs, companies, userPreferences } from '@/db/schemas';
import type { Database, Transaction } from '@/db/schemas/relations';
import type { ProfileInput } from '@/users/schemas/profile.schema';

async function reserveSlug(tx: Transaction, name: string) {
  const base =
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'company';
  let slug = base;
  for (;;) {
    const [reserved] = await tx
      .insert(brandSlugs)
      .values({ slug })
      .onConflictDoNothing()
      .returning();
    if (reserved) return reserved.slug;
    slug = base + '-' + randomUUID().slice(0, 8);
  }
}

export async function createProfile(
  tx: Transaction,
  userId: string,
  input: ProfileInput,
  mustChangePassword = false,
) {
  const { brandName, brandLogo, language } = input;
  const brandSlug = await reserveSlug(tx, brandName);
  await tx.insert(companies).values({ userId, brandName, brandSlug, brandLogo });
  await tx
    .insert(userPreferences)
    .values({ userId, language, mustChangePassword, lastSeenVersion: GATEWAY_VERSION });
}

export async function readProfile(db: Database | Transaction, userId: string) {
  const [profile] = await db
    .select({
      brandName: companies.brandName,
      brandLogo: companies.brandLogo,
      brandSlug: companies.brandSlug,
      lastSeenVersion: userPreferences.lastSeenVersion,
      language: userPreferences.language,
      mustChangePassword: userPreferences.mustChangePassword,
    })
    .from(companies)
    .innerJoin(userPreferences, eq(companies.userId, userPreferences.userId))
    .where(eq(companies.userId, userId));
  if (!profile) throw new NotFoundException('Profile not found');
  return profile;
}

export async function updateProfile(tx: Transaction, userId: string, input: ProfileInput) {
  const [current] = await tx
    .select({ slug: companies.brandSlug })
    .from(companies)
    .where(eq(companies.userId, userId))
    .for('update');
  if (!current) throw new NotFoundException('Company not found');
  const { brandName, brandLogo, language } = input;
  const brandSlug = current.slug ?? (await reserveSlug(tx, brandName));
  await tx
    .update(companies)
    .set({ brandName, brandLogo, brandSlug })
    .where(eq(companies.userId, userId));
  if (language)
    await tx.update(userPreferences).set({ language }).where(eq(userPreferences.userId, userId));
  return readProfile(tx, userId);
}

export type Profile = Awaited<ReturnType<typeof readProfile>>;
