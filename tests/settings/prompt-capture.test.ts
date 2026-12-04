import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { createTestApp, deleteAllUsers, setUpFirstUser } from '@tests/support/test-app';
import { truncateTables } from '@tests/support/truncate';

const ADA = { email: 'ada@example.com', password: "ada's password" };
const CAPTURED_BY_DEFAULT = { capture: true, defaultCapture: true, isDefault: true };

describe('Capture request prompts setting (e2e)', () => {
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

  function settingRequest(method: 'get' | 'put' | 'delete') {
    return request(app.getHttpServer())
      [method]('/api/settings/capture-request-prompts')
      .set('Cookie', adaCookie);
  }

  it('captures request prompts until a User turns it off', async () => {
    const response = await settingRequest('get').expect(200);

    expect(response.body).toEqual(CAPTURED_BY_DEFAULT);
  });

  it('saves the choice, shows it afterwards and returns to the default when reset', async () => {
    const saved = await settingRequest('put').send({ capture: false }).expect(200);
    const shown = await settingRequest('get').expect(200);
    const reset = await settingRequest('delete').expect(200);
    const shownAfterReset = await settingRequest('get').expect(200);

    const notCaptured = { capture: false, defaultCapture: true, isDefault: false };
    expect(saved.body).toEqual(notCaptured);
    expect(shown.body).toEqual(notCaptured);
    expect(reset.body).toEqual(CAPTURED_BY_DEFAULT);
    expect(shownAfterReset.body).toEqual(CAPTURED_BY_DEFAULT);
  });

  it('rejects a body that is not a boolean', async () => {
    await settingRequest('put').send({ capture: 'no' }).expect(400);
    await settingRequest('put').send({}).expect(400);

    expect((await settingRequest('get')).body).toEqual(CAPTURED_BY_DEFAULT);
  });
});
