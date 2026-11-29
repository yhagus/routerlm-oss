import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const DEFAULT_TTL = {
  seconds: 86_400,
  defaultSeconds: 86_400,
  isDefault: true,
  min: 60,
  max: 2_592_000,
};

describe('Response Cache TTL setting (e2e)', () => {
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

  function ttlRequest(method: 'get' | 'put' | 'delete') {
    return request(app.getHttpServer())
      [method]('/api/settings/response-cache-ttl')
      .set('Cookie', adaCookie);
  }

  it('shows the default until a User changes it', async () => {
    const response = await ttlRequest('get').expect(200);

    expect(response.body).toEqual(DEFAULT_TTL);
  });

  it('saves a new TTL and shows it afterwards', async () => {
    const saved = await ttlRequest('put').send({ seconds: 3600 }).expect(200);
    const shown = await ttlRequest('get').expect(200);

    const expected = { ...DEFAULT_TTL, seconds: 3600, isDefault: false };
    expect(saved.body).toEqual(expected);
    expect(shown.body).toEqual(expected);
  });

  it('rejects a TTL outside 60 seconds to 30 days or not a whole number', async () => {
    await ttlRequest('put').send({ seconds: 59 }).expect(400);
    await ttlRequest('put').send({ seconds: 2_592_001 }).expect(400);
    await ttlRequest('put').send({ seconds: 1.5 }).expect(400);
    await ttlRequest('put').send({}).expect(400);

    expect((await ttlRequest('get')).body).toEqual(DEFAULT_TTL);
  });

  it('returns to the default when reset', async () => {
    await ttlRequest('put').send({ seconds: 3600 }).expect(200);

    const reset = await ttlRequest('delete').expect(200);
    const shown = await ttlRequest('get').expect(200);

    expect(reset.body).toEqual(DEFAULT_TTL);
    expect(shown.body).toEqual(DEFAULT_TTL);
  });
});
