import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const DEFAULT_IDLE_TIME = { minutes: 60, defaultMinutes: 60, isDefault: true, min: 5, max: 10_080 };

describe('Affinity idle time setting (e2e)', () => {
  let app: NestNodeApplication;
  let adaCookie: string;

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('settings'));
    await deleteAllUsers(app);
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await app.close();
  });

  function idleTimeRequest(method: 'get' | 'put' | 'delete') {
    return request(app.getHttpServer())
      [method]('/api/settings/affinity-idle-time')
      .set('Cookie', adaCookie);
  }

  it('shows the default until a User changes it', async () => {
    const response = await idleTimeRequest('get').expect(200);

    expect(response.body).toEqual(DEFAULT_IDLE_TIME);
  });

  it('saves a new idle time and shows it afterwards', async () => {
    const saved = await idleTimeRequest('put').send({ minutes: 120 }).expect(200);
    const shown = await idleTimeRequest('get').expect(200);

    const expected = { ...DEFAULT_IDLE_TIME, minutes: 120, isDefault: false };
    expect(saved.body).toEqual(expected);
    expect(shown.body).toEqual(expected);
  });

  it('rejects an idle time outside 5 minutes to 7 days or not a whole number', async () => {
    await idleTimeRequest('put').send({ minutes: 4 }).expect(400);
    await idleTimeRequest('put').send({ minutes: 10_081 }).expect(400);
    await idleTimeRequest('put').send({ minutes: 5.5 }).expect(400);
    await idleTimeRequest('put').send({}).expect(400);

    expect((await idleTimeRequest('get')).body).toEqual(DEFAULT_IDLE_TIME);
  });

  it('returns to the default when reset', async () => {
    await idleTimeRequest('put').send({ minutes: 120 }).expect(200);

    const reset = await idleTimeRequest('delete').expect(200);
    const shown = await idleTimeRequest('get').expect(200);

    expect(reset.body).toEqual(DEFAULT_IDLE_TIME);
    expect(shown.body).toEqual(DEFAULT_IDLE_TIME);
  });
});
