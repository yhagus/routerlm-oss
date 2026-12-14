import { PasswordHasher, SessionService } from '@nestjs/authentication';
import type { INestApplicationContext } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '@/app.module';
import type { BackendRole } from '@/config/schemas/env.schema';
import { configureApp, createNodeAdapter } from '@/configure-app';
import type { Database } from '@/db/schemas/relations';
import { allowPrivateUpstreams } from './private-upstreams';
import { sessionCookieOf } from './session-cookie';
import { truncateTables } from './truncate';
import { adoptFixtureOwner } from './workspace-owner';

const SESSION_COOKIE_NAME = '__Host-sid';

const CHEAP_PASSWORD_HASHER = new PasswordHasher({ logN: 10 });

export interface TestApp {
  app: NestNodeApplication;
  db: Database;
}

export async function createTestApp(
  database?: Database,
  {
    allowsPrivateUpstreams = true,
    role = 'all',
  }: { allowsPrivateUpstreams?: boolean; role?: BackendRole } = {},
): Promise<TestApp> {
  const moduleBuilder = Test.createTestingModule({ imports: [AppModule.forRole(role)] })
    .overrideProvider(PasswordHasher)
    .useValue(CHEAP_PASSWORD_HASHER);
  if (database) moduleBuilder.overrideProvider(getDrizzleToken()).useValue(database);
  const moduleFixture = await moduleBuilder.compile();
  const app = moduleFixture.createNestApplication<NestNodeApplication>(createNodeAdapter());
  configureApp(app);
  await app.init();
  if (allowsPrivateUpstreams) await allowPrivateUpstreams(app, true);
  return { app, db: app.get<Database>(getDrizzleToken()) };
}

export async function deleteAllUsers(app: INestApplicationContext): Promise<void> {
  await truncateTables(app, sql.raw('users'));
}

export { sessionCookieOf } from './session-cookie';

export async function setUpFirstUser(
  app: NestNodeApplication,
  credentials: { email: string; password: string },
): Promise<string> {
  const fixtureOwnerCookie = await adoptFixtureOwner(app, credentials);
  if (fixtureOwnerCookie !== undefined) {
    return fixtureOwnerCookie;
  }
  const response = await request(app.getHttpServer())
    .post('/api/auth/setup')
    .send({ ...credentials, brandName: credentials.email.split('@')[0] })
    .expect(201);
  return sessionCookieOf(response);
}

export interface SignedInUser {
  id: string;
  cookie: string;
}

export async function signInNewTenant(
  app: NestNodeApplication,
  maintainerCookie: string,
  credentials: { email: string; password: string },
): Promise<SignedInUser> {
  const server = app.getHttpServer();
  const created = await request(server)
    .post('/api/users')
    .set('Cookie', maintainerCookie)
    .send({
      ...credentials,
      password: 'initial password',
      brandName: credentials.email.split('@')[0],
    })
    .expect(201);
  const cookie = await sessionCookieFor(app, created.body.id);
  await request(server)
    .post('/api/profile/password')
    .set('Cookie', cookie)
    .send({ currentPassword: 'initial password', password: credentials.password })
    .expect(204);
  return { id: created.body.id, cookie };
}

export async function sessionCookieFor(app: NestNodeApplication, userId: string): Promise<string> {
  const { token } = await app.get(SessionService).create(userId);
  return `${SESSION_COOKIE_NAME}=${token}`;
}
