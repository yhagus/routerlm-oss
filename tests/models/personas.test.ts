import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { models } from '@/db/schemas';
import { workspaceOwnerId } from '@tests/support/workspace-owner';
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
  it('previews only current memberships and supported variables on chat Models', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    const preview = path + '/personas/preview';
    const nextGroup = await insertModelGroup(app, db, 'premium');
    const render = (id: string) =>
      request(server)
        .post(preview)
        .set('Cookie', cookie)
        .send({ instructions: draft.instructions, groupId: id });
    await request(server).post(preview).send({ instructions: draft.instructions }).expect(401);
    await request(server)
      .post(preview)
      .set('Cookie', cookie)
      .send({ instructions: '{{provider}}' })
      .expect(400);
    await request(server)
      .post('/api/models/' + (await createModel('paint', 'image')) + '/personas/preview')
      .set('Cookie', cookie)
      .send({ instructions: draft.instructions })
      .expect(400);
    await render(nextGroup).expect(404);
    await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({ groupIds: [nextGroup], name: 'nova', displayName: 'Internal', personaEnabled: false })
      .expect(200);
    await render(groupId).expect(404);
    expect((await render(nextGroup).expect(200)).body.persona).toBe(
      'Help nova in premium group (premium)',
    );
  });

  it('warns when a legacy exact Model name takes precedence over the previewed group', async () => {
    const id = await createModel('atlas');
    const detail = await request(app.getHttpServer())
      .get('/api/models/' + id.toUpperCase())
      .set('Cookie', cookie)
      .expect(200);
    expect(detail.body.groups).toMatchObject([{ id: groupId }]);
    const preview = (group?: string) =>
      request(app.getHttpServer())
        .post('/api/models/' + id.toUpperCase() + '/personas/preview')
        .set('Cookie', cookie)
        .send({ instructions: draft.instructions, groupId: group })
        .expect(200);
    expect((await preview(groupId.toUpperCase())).body.shadowed).toBeUndefined();
    await db.insert(models).values({ userId: await workspaceOwnerId(app), name: 'everyday/atlas' });
    expect((await preview(groupId)).body).toMatchObject({
      persona: 'Help atlas in everyday group (everyday)',
      shadowed: true,
    });
    expect((await preview()).body.shadowed).toBeUndefined();
  });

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
  it('preserves concurrent instruction edits when renaming a Persona', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    const { body } = await request(server)
      .post(path + '/personas')
      .set('Cookie', cookie)
      .send(draft)
      .expect(201);
    const patch = (change: object) =>
      request(server)
        .patch(path + '/personas/' + body.id)
        .set('Cookie', cookie)
        .send(change);
    await patch({}).expect(400);
    await Promise.all([
      patch({ name: 'Writer' }).expect(200),
      patch({ instructions: 'Write clearly.' }).expect(200),
    ]);
    const detail = await request(server).get(path).set('Cookie', cookie).expect(200);
    expect(detail.body.personas).toMatchObject([
      { id: body.id, name: 'Writer', instructions: 'Write clearly.' },
    ]);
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

  it('remembers the selection while disabled and rolls back invalid switches', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    const other = '/api/models/' + (await createModel('nova'));
    const { body } = await request(server)
      .post(path + '/personas')
      .set('Cookie', cookie)
      .send(draft)
      .expect(201);
    const patch = (changes: object) =>
      request(server).patch(path).set('Cookie', cookie).send(changes);
    const detail = async () =>
      (await request(server).get(path).set('Cookie', cookie).expect(200)).body;
    expect((await detail()).selectedPersonaId).toBeNull();
    await patch({ selectedPersonaId: body.id }).expect(200);
    await patch({ personaEnabled: false }).expect(200);
    expect(await detail()).toMatchObject({ selectedPersonaId: body.id, personaEnabled: false });
    await patch({ personaEnabled: true, selectedPersonaId: crypto.randomUUID() }).expect(404);
    await request(server)
      .patch(other)
      .set('Cookie', cookie)
      .send({ selectedPersonaId: body.id })
      .expect(404);
    expect(await detail()).toMatchObject({ selectedPersonaId: body.id, personaEnabled: false });
    await patch({ personaEnabled: true }).expect(200);
    expect((await detail()).selectedPersonaId).toBe(body.id);
    await patch({ selectedPersonaId: null }).expect(200);
    expect((await detail()).selectedPersonaId).toBeNull();
  });

  it('serializes switches with deletion and replaces only the selected Persona', async () => {
    const server = app.getHttpServer();
    const path = '/api/models/' + (await createModel('atlas'));
    const other = '/api/models/' + (await createModel('nova'));
    const create = async (name: string): Promise<string> =>
      (
        await request(server)
          .post(path + '/personas')
          .set('Cookie', cookie)
          .send({ ...draft, name })
          .expect(201)
      ).body.id;
    const remove = (id: string) =>
      request(server)
        .delete(path + '/personas/' + id)
        .set('Cookie', cookie);
    const switchTo = (selectedPersonaId: string) =>
      request(server).patch(path).set('Cookie', cookie).send({ selectedPersonaId });
    const detail = async () =>
      (await request(server).get(path).set('Cookie', cookie).expect(200)).body;
    const first = await create('First');
    const second = await create('Second');
    await switchTo(first).expect(200);
    await request(server)
      .delete(other + '/personas/' + first)
      .set('Cookie', cookie)
      .expect(404);
    await remove('default').expect(400);
    await remove(second).expect(204);
    expect((await detail()).selectedPersonaId).toBe(first);
    await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({ personaEnabled: false })
      .expect(200);
    const [reads] = await Promise.all([
      Promise.all(Array.from({ length: 8 }, detail)),
      remove(first).expect(204),
    ]);
    for (const read of reads) {
      if (read.selectedPersonaId === null) expect(read.personas).toEqual([]);
      else expect(read).toMatchObject({ selectedPersonaId: first, personas: [{ id: first }] });
    }
    expect(await detail()).toMatchObject({
      personaEnabled: false,
      selectedPersonaId: null,
      personas: [],
    });
    const third = await create('Third');
    const [selection] = await Promise.all([switchTo(third), remove(third).expect(204)]);
    expect([200, 404]).toContain(selection.status);
    expect(await detail()).toMatchObject({
      personaEnabled: false,
      selectedPersonaId: null,
      personas: [],
    });
  });
});
