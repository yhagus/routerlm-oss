import { PasswordHasher } from '@nestjs/authentication';
import { HttpStatus, type INestApplicationContext } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { asc, eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { users } from '@/db/schemas';
import { normalizeEmail } from '@/users/models/user';
import { sessionCookieOf } from './session-cookie';

export const FIXTURE_OWNER_EMAIL = 'fixture-owner@example.com';
const FIXTURE_OWNER_PASSWORD = 'fixture owner password';

const sessionCookieByFixtureOwnerId = new Map<string, string>();

export async function workspaceOwnerId(app: INestApplicationContext): Promise<string> {
  const db = app.get<Database>(getDrizzleToken());
  const [maintainer] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'maintainer'))
    .orderBy(asc(users.createdAt), asc(users.id))
    .limit(1);
  if (maintainer) {
    return maintainer.id;
  }
  return servesHttp(app) ? setUpFixtureOwner(app, db) : insertFixtureOwner(db);
}

export async function adoptFixtureOwner(
  app: NestNodeApplication,
  credentials: { email: string; password: string },
): Promise<string | undefined> {
  const db = app.get<Database>(getDrizzleToken());
  const [fixtureOwner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, FIXTURE_OWNER_EMAIL));
  const sessionCookie = fixtureOwner && sessionCookieByFixtureOwnerId.get(fixtureOwner.id);
  if (!fixtureOwner || sessionCookie === undefined) {
    return undefined;
  }
  await db
    .update(users)
    .set({
      email: normalizeEmail(credentials.email),
      passwordHash: await app.get(PasswordHasher).hash(credentials.password),
    })
    .where(eq(users.id, fixtureOwner.id));
  sessionCookieByFixtureOwnerId.delete(fixtureOwner.id);
  return sessionCookie;
}

function servesHttp(app: INestApplicationContext): app is NestNodeApplication {
  return 'getHttpServer' in app;
}

async function setUpFixtureOwner(app: NestNodeApplication, db: Database): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/api/auth/setup')
    .send({ brandName: 'Fixture', email: FIXTURE_OWNER_EMAIL, password: FIXTURE_OWNER_PASSWORD });
  if (response.status === HttpStatus.NOT_FOUND) {
    return insertFixtureOwner(db);
  }
  sessionCookieByFixtureOwnerId.set(response.body.id, sessionCookieOf(response));
  return response.body.id;
}

async function insertFixtureOwner(db: Database): Promise<string> {
  const [fixtureOwner] = await db
    .insert(users)
    .values({ email: FIXTURE_OWNER_EMAIL, passwordHash: 'not-a-hash', role: 'maintainer' })
    .returning({ id: users.id });
  return fixtureOwner.id;
}

export async function insertTenant(app: INestApplicationContext, email: string): Promise<string> {
  const [tenant] = await app
    .get<Database>(getDrizzleToken())
    .insert(users)
    .values({ email, passwordHash: 'not-a-hash', role: 'tenant' })
    .returning({ id: users.id });
  return tenant.id;
}
