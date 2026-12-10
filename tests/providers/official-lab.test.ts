import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };

const ACME = {
  slug: 'acme',
  name: 'Acme AI',
  endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.acme.example/v1' }],
  authStyle: 'bearer',
};

describe("A Provider's Official Lab flag (e2e)", () => {
  let app: NestNodeApplication;
  let db: Database;
  let cookie: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createAcme(): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send(ACME)
      .expect(201);
    return created.body.id;
  }

  it('starts unflagged on a Provider the operator adds', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send(ACME)
      .expect(201);

    expect(created.body.officialLab).toBe(false);
  });

  it('cannot be set when the Provider is created', async () => {
    await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send({ ...ACME, officialLab: true })
      .expect(400);
  });

  it('cannot be changed by the operator', async () => {
    const id = await createAcme();

    await request(app.getHttpServer())
      .patch(`/api/providers/${id}`)
      .set('Cookie', cookie)
      .send({ officialLab: true })
      .expect(400);
  });

  it('is returned by the Provider list', async () => {
    const id = await createAcme();
    await db.update(providers).set({ officialLab: true }).where(eq(providers.id, id));

    const listed = await request(app.getHttpServer())
      .get('/api/providers')
      .set('Cookie', cookie)
      .expect(200);

    expect(listed.body).toMatchObject([{ officialLab: true }]);
  });
});
