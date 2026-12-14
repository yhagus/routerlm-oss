import { spawnSync } from 'node:child_process';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { settings, companies, emailRequests } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { WorkerModule } from '@/worker.module';
import {
  createTestApp,
  deleteAllUsers,
  setUpFirstUser,
  sessionCookieOf,
  sessionCookieFor,
} from '@tests/support/test-app';
import { smtpInbox, tokenFrom } from '@tests/support/smtp-inbox';
import { truncateTables } from '@tests/support/truncate';

describe('Company profiles and email onboarding', () => {
  let app: NestNodeApplication;
  let db: Database;
  let worker: TestingModule;
  let inbox: Awaited<ReturnType<typeof smtpInbox>>;
  let cookie: string;
  const admin = { email: 'maintainer@example.com', password: 'maintainer password' };
  const email = 'invitee@example.com';
  const credentials = { email, password: 'temporary password', brandName: 'Acme North' };
  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    inbox = await smtpInbox();
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
  });
  beforeEach(async () => {
    await db.delete(settings).where(eq(settings.key, 'smtp'));
    await deleteAllUsers(app);
    await truncateTables(app, sql.raw('mail_deliveries,email_requests,brand_slugs'));
    cookie = await setUpFirstUser(app, admin);
  });
  afterAll(async () => {
    await worker?.close();
    inbox?.close();
    await db.delete(settings).where(eq(settings.key, 'smtp'));
    await truncateTables(app, sql.raw('mail_deliveries,email_requests'));
    await app.close();
  });
  function smtpConfig() {
    return {
      enabled: true,
      host: '127.0.0.1',
      port: inbox.port,
      encryption: 'none',
      username: '',
      senderEmail: 'router@example.com',
      senderName: 'RouterLM',
      dashboardUrl: 'https://dashboard.example.com',
    };
  }
  it('requires confirmation of a migrated Company before opening a Workspace', async () => {
    const server = app.getHttpServer();
    await db.update(companies).set({ brandSlug: null });
    await request(server).get('/api/users').set('Cookie', cookie).expect(403);
    const profile = await request(server)
      .put('/api/profile')
      .set('Cookie', cookie)
      .send({ brandName: 'Acme Indonesia' })
      .expect(200);
    expect(profile.body.brandSlug).toBe('acme-indonesia');
    await request(server).get('/api/users').set('Cookie', cookie).expect(200);
  });
  it('requires a new password, keeps only the current session and preserves a reserved slug', async () => {
    const server = app.getHttpServer();
    const created = await request(server)
      .post('/api/users')
      .set('Cookie', cookie)
      .send(credentials)
      .expect(201);
    const user = await sessionCookieFor(app, created.body.id);
    const other = await sessionCookieFor(app, created.body.id);
    await request(server).get('/api/providers').set('Cookie', user).expect(403);
    const profile = await request(server).get('/api/profile').set('Cookie', user).expect(200);
    expect(profile.body).toMatchObject({ brandSlug: 'acme-north', mustChangePassword: true });
    await request(server)
      .post('/api/profile/password')
      .set('Cookie', user)
      .send({ currentPassword: credentials.password, password: 'replacement password' })
      .expect(204);
    await request(server).get('/api/auth/me').set('Cookie', other).expect(401);
    await request(server).get('/api/providers').set('Cookie', user).expect(200);
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    const uploaded = await request(server)
      .put('/api/profile')
      .set('Cookie', user)
      .field('brandName', 'Acme North')
      .attach('brandLogo', Buffer.from(png, 'base64'), 'logo.png')
      .expect(200);
    expect(uploaded.body.brandLogo).toBe('data:image/png;base64,' + png);
    const renamed = await request(server)
      .put('/api/profile')
      .set('Cookie', user)
      .send({ brandName: 'South', language: 'id' })
      .expect(200);
    expect(renamed.body).toMatchObject({
      brandSlug: 'acme-north',
      language: 'id',
      mustChangePassword: false,
    });
    await request(server)
      .put('/api/profile')
      .set('Cookie', user)
      .send({ brandName: 'South', brandLogo: 'data:image/png;base64,YQ==' })
      .expect(400);
    await request(server)
      .delete('/api/users/' + created.body.id)
      .set('Cookie', cookie)
      .expect(204);
    const next = await request(server)
      .post('/api/users')
      .set('Cookie', cookie)
      .send({ ...credentials, email: 'second@example.com' })
      .expect(201);
    const nextProfile = await request(server)
      .get('/api/profile')
      .set('Cookie', await sessionCookieFor(app, next.body.id))
      .expect(200);
    expect(nextProfile.body.brandSlug).toMatch(/^acme-north-/);
    const replacement = await request(server)
      .put('/api/profile')
      .set('Cookie', cookie)
      .send({ brandName: 'Acme North' })
      .expect(200);
    expect(replacement.body.brandSlug).toBe('maintainer');
  });
  it('recovers access through the operator CLI without SMTP', async () => {
    const server = app.getHttpServer();
    const account = { ...credentials, email: 'cli@example.com', brandName: 'CLI' };
    const { body } = await request(server)
      .post('/api/users')
      .set('Cookie', cookie)
      .send(account)
      .expect(201);
    const old = await sessionCookieFor(app, body.id);
    const password = 'new CLI password';
    const result = spawnSync('bun', ['src/recover-password.ts', account.email], {
      input: password,
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status, result.stderr).toBe(0);
    await request(server).get('/api/auth/me').set('Cookie', old).expect(401);
    const login = await request(server)
      .post('/api/auth/login')
      .send({ email: account.email, password })
      .expect(200);
    const { body: profile } = await request(server)
      .get('/api/profile')
      .set('Cookie', sessionCookieOf(login))
      .expect(200);
    expect(profile.mustChangePassword).toBe(false);
  }, 20000);
  it('keeps SMTP credentials private when reading and editing settings', async () => {
    const server = app.getHttpServer();
    const config = { ...smtpConfig(), username: 'mailer', encryption: 'tls' };
    const saved = await request(server)
      .put('/api/mail/settings')
      .set('Cookie', cookie)
      .send({ ...config, password: 'fixture password' })
      .expect(200);
    expect(saved.body.hasPassword).toBe(true);
    expect(saved.body).not.toHaveProperty('password');
    const view = await request(server).get('/api/mail/settings').set('Cookie', cookie).expect(200);
    expect(view.body).not.toHaveProperty('password');
    await request(server)
      .put('/api/mail/settings')
      .set('Cookie', cookie)
      .send({ ...config, host: 'new.example.com' })
      .expect(400);
  });
  it('keeps the previous link after a failed resend and invalidates it on revocation', async () => {
    const server = app.getHttpServer();
    await request(server)
      .put('/api/mail/settings')
      .set('Cookie', cookie)
      .send(smtpConfig())
      .expect(200);
    await request(server)
      .post('/api/invitations')
      .set('Cookie', cookie)
      .send({ email })
      .expect(204);
    async function waitForStatus(deliveryStatus: string) {
      return vi.waitFor(
        async () => {
          const pending = await request(server)
            .get('/api/invitations')
            .set('Cookie', cookie)
            .expect(200);
          expect(pending.body).toMatchObject([{ email, status: 'pending', deliveryStatus }]);
          return pending.body[0].id;
        },
        { timeout: 32000, interval: 500 },
      );
    }
    const id = await waitForStatus('sent');
    const token = tokenFrom(inbox.messages.at(-1) ?? '', 'accept-invitation');
    await db.update(emailRequests).set({ createdAt: new Date(Date.now() - 61000) });
    await request(server)
      .put('/api/mail/settings')
      .set('Cookie', cookie)
      .send({ ...smtpConfig(), port: 1 })
      .expect(200);
    await request(server)
      .post('/api/invitations/' + id + '/resend')
      .set('Cookie', cookie)
      .expect(204);
    await waitForStatus('failed');
    const logs = await request(server).get('/api/mail/logs').set('Cookie', cookie).expect(200);
    expect(logs.body[0]).toMatchObject({ status: 'failed', attempts: 3 });
    expect(JSON.stringify(logs.body)).not.toContain(token);
    await request(server).get('/api/auth/invitation').query({ token }).expect(200);
    await request(server)
      .delete('/api/invitations/' + id)
      .set('Cookie', cookie)
      .expect(204);
    await request(server).get('/api/auth/invitation').query({ token }).expect(400);
  }, 45000);
  it('sends single-use links through SMTP and ends sessions only after password reset', async () => {
    const server = app.getHttpServer();
    const config = smtpConfig();
    await request(server).put('/api/mail/settings').set('Cookie', cookie).send(config).expect(200);
    await request(server)
      .post('/api/invitations')
      .set('Cookie', cookie)
      .send({ email })
      .expect(204);
    await request(server)
      .post('/api/invitations')
      .set('Cookie', cookie)
      .send({ email })
      .expect(409);
    await request(server).post('/api/users').set('Cookie', cookie).send(credentials).expect(409);
    const pending = await request(server).get('/api/invitations').set('Cookie', cookie).expect(200);
    expect(pending.body).toMatchObject([{ email, status: 'pending' }]);
    await request(server)
      .post('/api/invitations/' + pending.body[0].id + '/resend')
      .set('Cookie', cookie)
      .expect(429);
    async function link(kind: string, route: string) {
      await vi.waitFor(
        async () => {
          const logs = await request(server)
            .get('/api/mail/logs')
            .set('Cookie', cookie)
            .expect(200);
          expect(logs.body).toContainEqual(expect.objectContaining({ kind, status: 'sent' }));
        },
        { timeout: 10000, interval: 150 },
      );
      return tokenFrom(inbox.messages.at(-1) ?? '', route);
    }
    const token = await link('invitation', 'accept-invitation');
    await request(server)
      .get('/api/auth/invitation')
      .query({ token })
      .expect(200, { email, language: 'en' });
    const input = { token, password: 'chosen password', brandName: 'Invitee' };
    const joined = await request(server)
      .post('/api/auth/accept-invitation')
      .send(input)
      .expect(201);
    expect(joined.body).toMatchObject({ role: 'tenant', email });
    const tenant = sessionCookieOf(joined);
    const profile = await request(server).get('/api/profile').set('Cookie', tenant).expect(200);
    expect(profile.body.brandSlug).toBe('invitee');
    expect(profile.body.mustChangePassword).toBe(false);
    await request(server).post('/api/auth/accept-invitation').send(input).expect(400);
    await request(server).get('/api/invitations').set('Cookie', cookie).expect(200, []);
    await request(server)
      .put('/api/users/' + joined.body.id + '/password')
      .set('Cookie', cookie)
      .expect(204);
    const reset = { token: await link('reset', 'reset-password'), password: 'new chosen password' };
    await request(server).get('/api/auth/me').set('Cookie', tenant).expect(200);
    await request(server).post('/api/auth/reset-password').send(reset).expect(204);
    await request(server).post('/api/auth/reset-password').send(reset).expect(400);
    await request(server).get('/api/auth/me').set('Cookie', tenant).expect(401);
    await request(server)
      .post('/api/auth/login')
      .send({ email, password: reset.password })
      .expect(200);
    await request(server)
      .post('/api/auth/forgot-password')
      .send({ email: 'unknown@example.com' })
      .expect(204);
    await request(server).post('/api/auth/forgot-password').send({ email }).expect(204);
  }, 30000);
});
