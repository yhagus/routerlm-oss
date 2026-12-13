import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { createTestApp, setUpFirstUser, signInNewTenant } from '@tests/support/test-app';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { deleteAllUpstreamData } from '@tests/support/upstream';

describe('Custom Provider Model Discovery', () => {
  let app: NestNodeApplication;
  let fake: FakeUpstream;
  let cookie: string;
  let maintainer: string;
  let providerId: string;
  const protocol = 'openai-chat';
  const post = (path: string) =>
    request(app.getHttpServer())
      .post('/api/' + path)
      .set('Cookie', cookie);
  const discover = (accountId?: string) =>
    post('upstream-models/discover').send({ providerId, protocol, accountId });
  const save = (revision: string, models: unknown[]) =>
    post('upstream-models/bulk-upsert').send({ providerId, protocol, revision, models });
  beforeAll(async () => {
    ({ app } = await createTestApp());
    await deleteAllUpstreamData(app);
    maintainer = await setUpFirstUser(app, { email: 'ops@example.com', password: 'ops password' });
    cookie = (
      await signInNewTenant(app, maintainer, {
        email: 'tenant@example.com',
        password: 'tenant password',
      })
    ).cookie;
  });
  beforeEach(async () => {
    fake = await FakeUpstream.start();
    const created = await post('providers')
      .send({
        slug: 'custom-' + fake.origin.split(':').at(-1),
        name: 'Test',
        authStyle: 'bearer',
        endpoints: [{ kind: 'chat', protocol, baseUrl: fake.origin + '/prefix/v1/' }],
      })
      .expect(201);
    providerId = created.body.id;
  });
  afterEach(async () => fake.close());
  afterAll(async () => app.close());
  it.each([
    [403, 'Permission denied'],
    [429, 'rate limit'],
    [500, 'HTTP 500'],
    [200, 'Unsupported model list'],
  ] as const)(
    'reports listing status %i without exposing upstream details',
    async (status, message) => {
      fake.reply({ kind: 'json', status, body: { detail: 'private message' } });
      const response = await discover().expect(502);
      expect(response.text).toContain(message);
      expect(response.text).not.toContain('private message');
      expect(fake.requests).toHaveLength(1);
    },
  );
  it('uses the selected header on both paths and ignores unsupported optional metadata', async () => {
    await request(app.getHttpServer())
      .patch('/api/providers/' + providerId)
      .set('Cookie', cookie)
      .send({
        authStyle: 'x-api-key',
        endpoints: [{ kind: 'chat', protocol, baseUrl: fake.origin }],
      })
      .expect(200);
    const key = 'test-discovery-key';
    const account = await post('provider-accounts').send({ providerId, key }).expect(201);
    fake.reply({ kind: 'json', status: 405, body: {} });
    fake.reply({
      kind: 'json',
      status: 200,
      body: {
        data: [{ id: 'one', context_length: 4096, capabilities: { custom: true }, name: null }],
      },
    });
    const result = await discover(account.body.id).expect(200);
    expect(result.body.rows[0].model).toEqual({ id: 'one', contextSize: 4096 });
    expect(fake.requests.map((r) => r.path)).toEqual(['/v1/models', '/models']);
    expect(fake.requests.map((r) => r.headers['x-api-key'])).toEqual([key, key]);
    fake.reply({ kind: 'json', status: 401, body: {} });
    const rejected = await discover(account.body.id).expect(502);
    expect(rejected.text).toContain('rejected the credential');
    expect(fake.requests).toHaveLength(3);
  });
  it('combines provider metadata, saves detected capabilities only for new models and preserves existing settings', async () => {
    fake.reply({
      kind: 'json',
      status: 200,
      body: {
        data: [
          {
            id: 'multi',
            architecture: { input_modalities: ['text', 'image'] },
            supported_parameters: ['tools', 'reasoning_effort', 'structured_outputs'],
          },
          {
            id: 'flags',
            capabilities: { function_calling: true, vision: false },
            input_modalities: ['image'],
            supports_reasoning: true,
          },
          {
            id: 'mixed',
            capabilities: ['vision', 'unknown', 'tools', 'tools'],
            supported_parameters: ['response_format'],
          },
          {
            id: 'vision-reasoning',
            architecture: { output_modalities: ['image'] },
            supported_parameters: ['response_format'],
            capabilities: { tools: 'true' },
          },
        ],
      },
    });
    const { body } = await discover().expect(200);
    const models = body.rows.map((row: { model: unknown }) => row.model);
    expect(models).toEqual([
      { id: 'multi', capabilities: ['vision', 'tools', 'reasoning', 'structured-output'] },
      { id: 'flags', capabilities: ['tools', 'reasoning'] },
      { id: 'mixed', capabilities: ['vision', 'tools'] },
      { id: 'vision-reasoning' },
    ]);
    await save(body.revision, models).expect(200);
    await save(body.revision, [{ id: 'multi', capabilities: ['tools'], contextSize: 8192 }]).expect(
      200,
    );
    const list = await request(app.getHttpServer())
      .get('/api/upstream-models')
      .set('Cookie', cookie)
      .expect(200);
    expect(list.body).toContainEqual(
      expect.objectContaining({
        providerId,
        upstreamModelId: 'multi',
        capabilities: ['vision', 'tools', 'reasoning', 'structured-output'],
        contextSize: 8192,
      }),
    );
  });
  it('previews anonymous fallback, deduplicates and only fills missing fields on repeat imports', async () => {
    fake.reply({ kind: 'json', status: 404, body: {} });
    fake.reply({
      kind: 'json',
      status: 200,
      body: {
        has_more: true,
        data: [
          { id: 'one' },
          { id: 'one' },
          { id: 'image', kind: 'image' },
          {},
          { id: 'two' },
          { id: 'two', name: 'Other' },
        ],
      },
    });
    const { body } = await discover().expect(200);
    expect(fake.requests.map((r) => r.path)).toEqual(['/prefix/v1/models', '/prefix/models']);
    expect(fake.lastRequest.headers.authorization).toBeUndefined();
    expect(body.more).toBe(true);
    expect(body.rows.map((r: { status: string }) => r.status)).toEqual([
      'New',
      'Invalid',
      'Invalid',
      'Invalid',
    ]);
    const model = body.rows[0].model;
    await save(body.revision, [model]).expect(200, { created: 1, updated: 0, unchanged: 0 });
    const richer = { ...model, name: 'Replacement', contextSize: 4096 };
    await save(body.revision, [richer, { id: 'bad', kind: 'image' }]).expect(400);
    await save(body.revision, [richer]).expect(200, { created: 0, updated: 1, unchanged: 0 });
    await save(body.revision, [richer]).expect(200, { created: 0, updated: 0, unchanged: 1 });
    const list = await request(app.getHttpServer())
      .get('/api/upstream-models')
      .set('Cookie', cookie)
      .expect(200);
    expect(list.body).toContainEqual(
      expect.objectContaining({
        providerId,
        name: 'one',
        contextSize: 4096,
        isEnabled: false,
        protocols: [protocol],
      }),
    );
  });
  it('never retries a 401 and sends only an explicitly selected credential', async () => {
    fake.reply({ kind: 'json', status: 401, body: { detail: 'private message' } });
    const failed = await discover().expect(502);
    expect(failed.text).not.toContain('private message');
    expect(failed.text).toContain('Authentication required');
    expect(fake.requests).toHaveLength(1);
    const key = 'test-discovery-key';
    const account = await post('provider-accounts')
      .send({ providerId, key, name: 'Test' })
      .expect(201);
    fake.reply({ kind: 'json', status: 200, body: { data: [] } });
    await discover(account.body.id).expect(200);
    expect(fake.lastRequest.headers.authorization).toBe('Bearer ' + key);
  });
  it('isolates workspaces, honors overrides and rejects stale selections', async () => {
    await discover().set('Cookie', maintainer).expect(404);
    expect(fake.requests).toHaveLength(0);
    fake.reply({ kind: 'json', status: 200, body: { data: [{ id: 'one' }] } });
    const { body } = await discover().expect(200);
    await request(app.getHttpServer())
      .patch('/api/providers/' + providerId)
      .set('Cookie', cookie)
      .send({
        endpoints: [{ kind: 'chat', protocol, baseUrl: fake.origin, discoveryPath: '/custom' }],
      })
      .expect(200);
    await save(body.revision, [{ id: 'one' }]).expect(409);
    fake.reply({ kind: 'json', status: 404, body: {} });
    await discover().expect(502);
    expect(fake.lastRequest.path).toBe('/custom');
    expect(fake.requests).toHaveLength(2);
  });
});
