import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { insertModelGroup } from '@tests/support/model-groups';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };

describe('Model Personas (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let cookie: string;
  let groupId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    groupId = await insertModelGroup(app, db, 'everyday');
  });

  afterAll(async () => {
    await app.close();
  });

  async function createModel(name: string, kind?: string): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/models')
      .set('Cookie', cookie)
      .send({ name, kind, groupIds: [groupId] })
      .expect(201);
    return created.body.id;
  }

  const draft = {
    name: 'Guide',
    instructions: 'Help {{model_name}} in {{group_name}} ({{group_slug}})',
  };
  it('creates and edits custom Personas while disabled and retains the saved ID', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({ personaEnabled: false })
      .expect(200);
    const { body } = await request(server)
      .post(path + '/personas')
      .set('Cookie', cookie)
      .send(draft)
      .expect(201);
    expect(body.id).toEqual(expect.any(String));
    const edit = { name: 'Writer', instructions: 'Write clearly.' };
    await request(server)
      .patch(path + '/personas/' + body.id)
      .set('Cookie', cookie)
      .send(edit)
      .expect(200);
    const detail = await request(server).get(path).set('Cookie', cookie).expect(200);
    expect(detail.body).toMatchObject({
      personaEnabled: false,
      personas: [{ ...edit, id: body.id }],
    });
  });
  it('validates names, instruction lengths and template variables on both writes', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas')) + '/personas';
    const create = (fields: typeof draft) =>
      request(server).post(path).set('Cookie', cookie).send(fields);
    const { body } = await create({ name: 'x', instructions: 'y' }).expect(201);
    await create({ name: 'n'.repeat(100), instructions: 'a'.repeat(16000) }).expect(201);
    await create({ ...draft, name: 'X' }).expect(409);
    for (const invalid of [
      { name: '' },
      { name: '  ' },
      { name: 'n'.repeat(101) },
      { name: 'DeFaUlT Persona' },
      { instructions: '' },
      { instructions: '  \n' },
      { instructions: 'a'.repeat(16001) },
      { instructions: '{{model_name}} {{provider}}' },
      { instructions: '{{ group_name }}' },
    ]) {
      await create({ ...draft, ...invalid }).expect(400);
      await request(server)
        .patch(path + '/' + body.id)
        .set('Cookie', cookie)
        .send({ ...draft, ...invalid })
        .expect(400);
    }
  });
  it('keeps concurrent creates within 50 entries and still accepts edits', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    const create = (index: number) =>
      request(server)
        .post(path + '/personas')
        .set('Cookie', cookie)
        .send({ ...draft, name: 'Guide ' + index });
    for (let i = 0; i < 49; i++) await create(i).expect(201);
    const results = await Promise.all([create(50), create(51), create(52)]);
    expect(results.map((result) => result.status).sort((a, b) => a - b)).toEqual([201, 409, 409]);
    const detail = await request(server).get(path).set('Cookie', cookie).expect(200);
    expect(detail.body.personas).toHaveLength(50);
    await request(server)
      .patch(path + '/personas/' + detail.body.personas[0].id)
      .set('Cookie', cookie)
      .send(draft)
      .expect(200);
  });
  it('scopes names and edits to a single chat Model behind dashboard authentication', async () => {
    const server = app.getHttpServer();
    const atlas = '/api/models/' + (await createModel('atlas')) + '/personas';
    const nova = '/api/models/' + (await createModel('nova')) + '/personas';
    const image = '/api/models/' + (await createModel('paint', 'image')) + '/personas';
    await request(server).post(atlas).send(draft).expect(401);
    await request(server).post(image).set('Cookie', cookie).send(draft).expect(400);
    const { body } = await request(server)
      .post(atlas)
      .set('Cookie', cookie)
      .send(draft)
      .expect(201);
    await request(server).post(nova).set('Cookie', cookie).send(draft).expect(201);
    await request(server)
      .patch(nova + '/' + body.id)
      .set('Cookie', cookie)
      .send({ ...draft, name: 'Other' })
      .expect(404);
  });
});
