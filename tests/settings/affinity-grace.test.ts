import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const DEFAULT_GRACE = { seconds: 0, defaultSeconds: 0, isDefault: true, min: 0, max: 600 };

describe('Affinity grace setting (e2e)', () => {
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

  function graceRequest(method: 'get' | 'put' | 'delete') {
    return request(app.getHttpServer())
      [method]('/api/settings/affinity-grace')
      .set('Cookie', adaCookie);
  }

  it('shows the default until a User changes it', async () => {
    const response = await graceRequest('get').expect(200);

    expect(response.body).toEqual(DEFAULT_GRACE);
  });

  it('saves a new grace and shows it afterwards', async () => {
    const saved = await graceRequest('put').send({ seconds: 10 }).expect(200);
    const shown = await graceRequest('get').expect(200);

    const expected = { ...DEFAULT_GRACE, seconds: 10, isDefault: false };
    expect(saved.body).toEqual(expected);
    expect(shown.body).toEqual(expected);
  });

  it('rejects a grace outside 0 to 600 seconds or not a whole number', async () => {
    await graceRequest('put').send({ seconds: -1 }).expect(400);
    await graceRequest('put').send({ seconds: 601 }).expect(400);
    await graceRequest('put').send({ seconds: 1.5 }).expect(400);
    await graceRequest('put').send({}).expect(400);

    expect((await graceRequest('get')).body).toEqual(DEFAULT_GRACE);
  });

  it('returns to the default when reset', async () => {
    await graceRequest('put').send({ seconds: 10 }).expect(200);

    const reset = await graceRequest('delete').expect(200);
    const shown = await graceRequest('get').expect(200);

    expect(reset.body).toEqual(DEFAULT_GRACE);
    expect(shown.body).toEqual(DEFAULT_GRACE);
  });
});
