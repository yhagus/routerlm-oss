import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import { providers, upstreamModels } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const modelsDev = await FakeUpstream.start();
process.env.MODELS_DEV_API_URL = `${modelsDev.origin}/api.json`;
process.env.MODELS_DEV_TIMEOUT_MS = '1000';
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };

const PROVIDER_SLUG = 'anthropic';
const HELD_MODEL_ID = 'claude-held';

function modelsDevModel(id: string, releaseDate?: string) {
  return releaseDate === undefined
    ? { id, name: `Name of ${id}` }
    : { id, name: `Name of ${id}`, release_date: releaseDate };
}

function expectedModel(id: string, releaseDate: string | null, held: boolean) {
  return {
    providerSlug: PROVIDER_SLUG,
    providerName: 'Anthropic',
    upstreamModelId: id,
    name: `Name of ${id}`,
    releaseDate,
    held,
  };
}

function replyWithAnthropicModels(models: Array<ReturnType<typeof modelsDevModel>>): void {
  modelsDev.replyTo('/api.json', {
    kind: 'json',
    status: 200,
    body: {
      anthropic: { models: Object.fromEntries(models.map((model) => [model.id, model])) },
      unmapped: { models: { 'not-ours': modelsDevModel('not-ours', '2026-11-01') } },
    },
  });
}

async function addProvider(db: Database, slug: string, name: string): Promise<void> {
  await db.insert(providers).values({
    slug,
    name,
    endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: `https://api.${slug}.example` }],
    authStyle: 'bearer',
  });
}

describe('Catalog Gaps API (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let cookie: string;

  beforeEach(async () => {
    modelsDev.reset();
    ({ app, db } = await createTestApp());
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    const [provider] = await db
      .insert(providers)
      .values({
        slug: PROVIDER_SLUG,
        name: 'Anthropic',
        endpoints: [
          {
            kind: 'chat',
            protocol: 'anthropic-messages',
            baseUrl: 'https://api.anthropic.example',
          },
        ],
        authStyle: 'x-api-key',
      })
      .returning({ id: providers.id });
    await db
      .insert(upstreamModels)
      .values({ providerId: provider.id, upstreamModelId: HELD_MODEL_ID, contextSize: 200_000 });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await modelsDev.close();
  });

  function listGaps(query: Record<string, string | number> = {}) {
    return request(app.getHttpServer()).get('/api/catalog/gaps').set('Cookie', cookie).query(query);
  }

  it('lists every model with whether the Catalog holds it, undated models last', async () => {
    replyWithAnthropicModels([
      modelsDevModel(HELD_MODEL_ID, '2026-10-01'),
      modelsDevModel('claude-new', '2026-11-05'),
      modelsDevModel('claude-undated'),
    ]);

    const response = await listGaps().expect(200);

    expect(response.body).toMatchObject({
      items: [
        expectedModel('claude-new', '2026-11-05', false),
        expectedModel(HELD_MODEL_ID, '2026-10-01', true),
        expectedModel('claude-undated', null, false),
      ],
      total: 3,
      page: 1,
      pageSize: 50,
    });
    expect(new Date(response.body.checkedAt).getTime()).toBeGreaterThan(0);
  });

  it('returns one page of the newest-first list across providers', async () => {
    await addProvider(db, 'deepseek', 'DeepSeek');
    const asModels = (ids: Array<[string, string]>) => ({
      models: Object.fromEntries(ids.map(([id, date]) => [id, modelsDevModel(id, date)])),
    });
    modelsDev.replyTo('/api.json', {
      kind: 'json',
      status: 200,
      body: {
        anthropic: asModels([
          ['claude-3', '2026-03-03'],
          ['claude-2', '2026-02-02'],
          ['claude-1', '2026-01-01'],
        ]),
        deepseek: asModels([
          ['ds-5', '2026-05-05'],
          ['ds-4', '2026-04-04'],
          ['ds-2', '2026-02-02'],
          ['ds-1', '2026-01-01'],
        ]),
      },
    });

    const response = await listGaps({ page: 2, pageSize: 3 }).expect(200);

    expect(
      response.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual(['claude-2', 'ds-2', 'claude-1']);
    expect(response.body.total).toBe(7);
    expect(response.body.page).toBe(2);
    expect(response.body.pageSize).toBe(3);
  });

  it('narrows by model id, model name or provider name', async () => {
    await addProvider(db, 'deepseek', 'DeepSeek');
    const asModels = (ids: string[]) => ({
      models: Object.fromEntries(ids.map((id) => [id, modelsDevModel(id, '2026-11-01')])),
    });
    modelsDev.replyTo('/api.json', {
      kind: 'json',
      status: 200,
      body: {
        anthropic: asModels(['claude-1', 'claude-2']),
        deepseek: asModels(['ds-1']),
      },
    });

    const byProvider = await listGaps({ q: 'deepseek' }).expect(200);
    expect(
      byProvider.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual(['ds-1']);

    const byName = await listGaps({ q: 'name of claude-2' }).expect(200);
    expect(
      byName.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual(['claude-2']);

    const byModelId = await listGaps({ q: 'claude-1' }).expect(200);
    expect(
      byModelId.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual(['claude-1']);
  });

  it('filters by whether the Catalog holds the model', async () => {
    replyWithAnthropicModels([
      modelsDevModel(HELD_MODEL_ID, '2026-10-01'),
      modelsDevModel('claude-new', '2026-11-05'),
    ]);

    const held = await listGaps({ held: 'true' }).expect(200);
    expect(
      held.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual([HELD_MODEL_ID]);

    const notHeld = await listGaps({ held: 'false' }).expect(200);
    expect(
      notHeld.body.items.map((model: { upstreamModelId: string }) => model.upstreamModelId),
    ).toEqual(['claude-new']);
  });

  it('reads models.dev once, then answers from its cache', async () => {
    replyWithAnthropicModels([modelsDevModel('claude-new', '2026-11-05')]);

    await listGaps().expect(200);
    await listGaps({ q: 'claude' }).expect(200);

    expect(modelsDev.requests).toHaveLength(1);
  });

  it('answers an empty page when models.dev cannot be reached', async () => {
    modelsDev.reply({ kind: 'reset' });

    const response = await listGaps().expect(200);

    expect(response.body).toEqual({
      checkedAt: null,
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
  });

  it('does not follow a redirect from models.dev', async () => {
    modelsDev.replyTo('/api.json', {
      kind: 'json',
      status: 302,
      body: {},
      headers: { location: '/elsewhere.json' },
    });
    modelsDev.replyTo('/elsewhere.json', {
      kind: 'json',
      status: 200,
      body: { anthropic: { models: { 'claude-new': modelsDevModel('claude-new', '2026-11-05') } } },
    });

    const response = await listGaps().expect(200);

    expect(response.body).toEqual({
      checkedAt: null,
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    expect(modelsDev.requests.map((received) => received.path)).toEqual(['/api.json']);
  });

  it('rejects a request without a session', async () => {
    await request(app.getHttpServer()).get('/api/catalog/gaps').expect(401);
  });
});
