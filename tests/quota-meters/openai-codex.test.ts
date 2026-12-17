import { randomUUID } from 'node:crypto';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import type { CatalogProvider } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providers } from '@/db/schemas';
import { FakeUpstream } from '@tests/support/fake-upstream';
import { insertOpenAiResponsesModel } from '@tests/support/inference';
import {
  accessToken,
  addCodexLoginAccount,
  offerCodexOauthLogin,
} from '@tests/support/openai-codex-oauth';
import { createTestApp, setUpFirstUser } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

const OPERATOR = { email: 'ops@example.com', password: 'ops password' };
const HOUR_SECONDS = 3600;

describe('Usage Resets of an OpenAI Codex Provider Account (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let openAi: FakeUpstream;
  let catalogCodex: CatalogProvider;
  let cookie: string;
  let providerId: string;
  let token: string;
  let accountId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    openAi = await FakeUpstream.start();
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const codex = catalog.find((provider) => provider.slug === 'openai-codex');
    if (!codex) throw new Error('the Catalog has no OpenAI Codex Provider');
    catalogCodex = codex;
  });

  beforeEach(async () => {
    openAi.reset();
    await deleteAllUpstreamData(app);
    cookie = await setUpFirstUser(app, OPERATOR);
    ({ providerId } = await insertOpenAiResponsesModel(app, db, {
      modelName: 'smart',
      baseUrl: openAi.baseUrl,
    }));
    await db
      .update(providers)
      .set({ quirks: catalogCodex.quirks, quotaReader: catalogCodex.quotaReader ?? null })
      .where(eq(providers.id, providerId));
    await offerCodexOauthLogin(db, providerId, openAi.origin);
    token = accessToken('granted', HOUR_SECONDS);
    accountId = await addCodexLoginAccount(app, db, providerId, {
      accessToken: token,
      refreshToken: 'codex-refresh-token-0123',
    });
  });

  afterAll(async () => {
    await openAi.close();
    await app.close();
  });

  function readQuotaNow() {
    return request(app.getHttpServer())
      .post(`/api/provider-accounts/${accountId}/quota-reading`)
      .set('Cookie', cookie)
      .expect(400);
  }

  function useReset(resetId: string, body: object = { idempotencyKey: randomUUID() }) {
    return request(app.getHttpServer())
      .post(`/api/provider-accounts/${accountId}/usage-resets/${resetId}/use`)
      .set('Cookie', cookie)
      .send(body);
  }

  it('rejects quota reads and reset redemption without contacting ChatGPT', async () => {
    await readQuotaNow();
    await useReset(randomUUID()).expect(409);
    expect(openAi.requests).toHaveLength(0);
  });
});
