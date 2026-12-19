import type { NestNodeApplication } from '@nestjs/platform-node';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData, insertRouteTo } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };

const ACME_LARGE = {
  upstreamModelId: 'acme-large',
  name: 'Acme Large',
  capabilities: ['vision', 'tools'],
  contextSize: 200_000,
  maxOutputTokens: 32_000,
  inputPrice: 3,
  outputPrice: 15,
  cacheReadPrice: 0.3,
  cacheWritePrice: 3.75,
  releaseDate: '2026-02-10',
};

describe('Upstream Models (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let cookie: string;
  let providerId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });

  beforeEach(async () => {
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    const provider = await request(app.getHttpServer())
      .post('/api/providers')
      .set('Cookie', cookie)
      .send({
        slug: 'acme',
        name: 'Acme AI',
        endpoints: [
          { kind: 'chat', protocol: 'anthropic-messages', baseUrl: 'https://api.acme.example' },
        ],
        authStyle: 'x-api-key',
      })
      .expect(201);
    providerId = provider.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  async function createAcmeLarge(): Promise<string> {
    const created = await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE })
      .expect(201);
    return created.body.id;
  }

  it('adds an Upstream Model with Capabilities, limits and prices, and lists it', async () => {
    await createAcmeLarge();

    const list = await request(app.getHttpServer())
      .get('/api/upstream-models')
      .set('Cookie', cookie)
      .expect(200);

    expect(list.body).toEqual([
      expect.objectContaining({ providerId, ...ACME_LARGE, kind: 'chat', isEnabled: true }),
    ]);
  });

  it('sets, validates and clears direct chat deadlines', async () => {
    const server = app.getHttpServer();
    const limits = { connectTimeoutMs: 20000, firstTokenTimeoutMs: 60000, totalTimeoutMs: 600000 };
    const created = await request(server)
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE, ...limits })
      .expect(201);
    expect(created.body).toMatchObject(limits);
    const path = `/api/upstream-models/${created.body.id}`;
    await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({ connectTimeoutMs: 0 })
      .expect(400);
    const cleared = await request(server)
      .patch(path)
      .set('Cookie', cookie)
      .send({ connectTimeoutMs: null })
      .expect(200);
    expect(cleared.body).toMatchObject({ ...limits, connectTimeoutMs: null });
  });

  it('keeps the unit prices and media limits it is given, and clears one', async () => {
    const server = app.getHttpServer();
    const unitPricesAndLimits = {
      pricePerImage: 0.04,
      pricePerImageBySize: { '1K': 0.04, '2K': 0.075 },
      pricePerInputImage: 0.003,
      pricePerSecondByResolution: { '480P': 0.05, '1080P': 0.2 },
      pricePerMillionCharacters: 20,
      pricePerAudioSecond: 0.000035,
      maxInputImages: 9,
      minDurationSeconds: 2,
      maxDurationSeconds: 30,
      resolutions: ['480P', '1080P'],
      sizes: ['1024*1024', '2048*2048'],
    };
    const created = await request(server)
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE, ...unitPricesAndLimits })
      .expect(201);

    const cleared = await request(server)
      .patch(`/api/upstream-models/${created.body.id}`)
      .set('Cookie', cookie)
      .send({ pricePerImageBySize: null })
      .expect(200);

    expect(created.body).toMatchObject(unitPricesAndLimits);
    expect(cleared.body).toMatchObject({ pricePerImage: 0.04, pricePerImageBySize: null });
  });

  it('refuses an Upstream Model of a Kind its Provider has no endpoint for, naming the Kind', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE, kind: 'image' })
      .expect(400);

    expect(response.body.message).toBe('The Provider has no endpoint for the Kind image');
  });

  it('refuses to change an Upstream Model to a Kind its Provider has no endpoint for', async () => {
    const id = await createAcmeLarge();

    await request(app.getHttpServer())
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ kind: 'video' })
      .expect(400);
  });

  describe('on a Provider with chat and image endpoints', () => {
    beforeEach(async () => {
      await request(app.getHttpServer())
        .patch(`/api/providers/${providerId}`)
        .set('Cookie', cookie)
        .send({
          endpoints: [
            { kind: 'chat', protocol: 'anthropic-messages', baseUrl: 'https://api.acme.example' },
            {
              kind: 'image',
              protocol: 'dashscope-image',
              baseUrl: 'https://media.acme.example/api/v1',
            },
          ],
        })
        .expect(200);
    });

    it('creates an image Upstream Model without a context size', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/upstream-models')
        .set('Cookie', cookie)
        .send({ providerId, ...ACME_LARGE, kind: 'image', capabilities: [], contextSize: null })
        .expect(201);

      expect(created.body).toMatchObject({ kind: 'image', contextSize: null });
    });

    it('refuses to change the Kind of an Upstream Model a Route uses', async () => {
      const id = await createAcmeLarge();
      await insertRouteTo(app, db, id, 'smart');

      const response = await request(app.getHttpServer())
        .patch(`/api/upstream-models/${id}`)
        .set('Cookie', cookie)
        .send({ kind: 'image' })
        .expect(400);

      expect(response.body.message).toBe(
        "Routes use this Upstream Model, so its Kind can't change; remove them first",
      );
    });

    it('changes the Kind of an Upstream Model no Route uses', async () => {
      const id = await createAcmeLarge();

      await request(app.getHttpServer())
        .patch(`/api/upstream-models/${id}`)
        .set('Cookie', cookie)
        .send({ kind: 'image' })
        .expect(200);
    });
  });

  it('edits Capabilities and prices, and clears a price the Provider stopped publishing', async () => {
    const id = await createAcmeLarge();

    const updated = await request(app.getHttpServer())
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ capabilities: ['reasoning'], outputPrice: 12.5, cacheWritePrice: null })
      .expect(200);

    expect(updated.body).toMatchObject({
      capabilities: ['reasoning'],
      inputPrice: 3,
      outputPrice: 12.5,
      cacheWritePrice: null,
    });
  });

  it('changes and clears the Release Date', async () => {
    const server = app.getHttpServer();
    const id = await createAcmeLarge();

    const changed = await request(server)
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ releaseDate: '2026-02-12' })
      .expect(200);
    const cleared = await request(server)
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ releaseDate: null })
      .expect(200);

    expect(changed.body.releaseDate).toBe('2026-02-12');
    expect(cleared.body.releaseDate).toBeNull();
  });

  it('changes and clears the name', async () => {
    const server = app.getHttpServer();
    const id = await createAcmeLarge();

    const changed = await request(server)
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ name: 'Acme Large 2' })
      .expect(200);
    const cleared = await request(server)
      .patch(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .send({ name: null })
      .expect(200);

    expect(changed.body.name).toBe('Acme Large 2');
    expect(cleared.body.name).toBeNull();
  });

  it('adds an Upstream Model without a Release Date', async () => {
    const { releaseDate: _omitted, ...withoutReleaseDate } = ACME_LARGE;

    const created = await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...withoutReleaseDate })
      .expect(201);

    expect(created.body.releaseDate).toBeNull();
  });

  it("refuses a Release Date that isn't YYYY-MM-DD", async () => {
    await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE, releaseDate: '2026/01/01' })
      .expect(400);
  });

  it('refuses a second Upstream Model with the same name at one Provider', async () => {
    await createAcmeLarge();

    await request(app.getHttpServer())
      .post('/api/upstream-models')
      .set('Cookie', cookie)
      .send({ providerId, ...ACME_LARGE })
      .expect(409);
  });

  it('refuses to delete an Upstream Model a Route uses, naming the Model', async () => {
    const server = app.getHttpServer();
    const id = await createAcmeLarge();
    await insertRouteTo(app, db, id, 'smart');

    const refused = await request(server)
      .delete(`/api/upstream-models/${id}`)
      .set('Cookie', cookie)
      .expect(409);

    expect(refused.body.message).toContain('smart');
  });

  describe('filtering the list for a picker', () => {
    async function createGlobex(): Promise<string> {
      const created = await request(app.getHttpServer())
        .post('/api/providers')
        .set('Cookie', cookie)
        .send({
          slug: 'globex',
          name: 'Globex AI',
          endpoints: [
            {
              kind: 'chat',
              protocol: 'anthropic-messages',
              baseUrl: 'https://api.globex.example',
            },
            {
              kind: 'image',
              protocol: 'dashscope-image',
              baseUrl: 'https://media.globex.example/api/v1',
            },
          ],
          authStyle: 'x-api-key',
        })
        .expect(201);
      const globexProviderId: string = created.body.id;
      return globexProviderId;
    }

    beforeEach(async () => {
      const server = app.getHttpServer();
      await createAcmeLarge();
      const globexId = await createGlobex();
      await request(server)
        .post('/api/upstream-models')
        .set('Cookie', cookie)
        .send({
          providerId: globexId,
          ...ACME_LARGE,
          upstreamModelId: 'globex-small',
          name: 'Globex Small',
        })
        .expect(201);
      await request(server)
        .post('/api/upstream-models')
        .set('Cookie', cookie)
        .send({
          providerId: globexId,
          ...ACME_LARGE,
          kind: 'image',
          capabilities: [],
          contextSize: null,
          upstreamModelId: 'globex-image',
          name: 'Globex Image',
        })
        .expect(201);
    });

    async function listIds(query: string): Promise<string[]> {
      const list = await request(app.getHttpServer())
        .get(`/api/upstream-models?${query}`)
        .set('Cookie', cookie)
        .expect(200);
      return list.body.map(
        (upstreamModel: { upstreamModelId: string }) => upstreamModel.upstreamModelId,
      );
    }

    it('searches ids and names case-insensitively', async () => {
      expect(await listIds('q=SMALL')).toEqual(['globex-small']);
      expect(await listIds('q=acme')).toEqual(['acme-large']);
    });

    it('narrows by Provider and by Kind', async () => {
      expect(await listIds(`providerId=${providerId}`)).toEqual(['acme-large']);
      expect(await listIds('kind=image')).toEqual(['globex-image']);
    });

    it('caps the number of listed Upstream Models and refuses a limit above the cap', async () => {
      expect(await listIds('limit=2')).toHaveLength(2);

      await request(app.getHttpServer())
        .get('/api/upstream-models?limit=501')
        .set('Cookie', cookie)
        .expect(400);
    });
  });
});
