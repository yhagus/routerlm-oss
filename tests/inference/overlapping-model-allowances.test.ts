import { getQueueToken } from '@nestjs/bullmq';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { Database } from '@/db/schemas/relations';
import type { UsageLogSummary } from '@/usage/models/usage';
import { models, upstreamModels } from '@/db/schemas';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { createApiKey } from '@tests/support/api-keys';
import { FakeUpstream, openAiChatFixture } from '@tests/support/fake-upstream';
import { insertOpenAiChatModel, UPSTREAM_MODEL_ID } from '@tests/support/inference';
import { insertModelGroup } from '@tests/support/model-groups';
import { insertModelAllowance, setModelAllowanceSpent } from '@tests/support/model-allowances';
import { truncateTables } from '@tests/support/truncate';
import { deleteAllUpstreamData } from '@tests/support/upstream';
import { untilUsageQueueIsDrained } from '@tests/support/usage-queue';
import type { ChatClient } from '@tests/support/chat-client';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp, setUpFirstUser } = await import('@tests/support/test-app');
const { WorkerModule } = await import('@/worker.module');
const { USAGE_QUEUE } = await import('@/queue/models/queue-names');
const { startChatClient } = await import('@tests/support/chat-client');

const ADA = { email: 'ada@example.com', password: "ada's password" };
const PRICE_PER_MILLION_TOKENS = 1000;
const REPORTED_USAGE = { prompt_tokens: 120, completion_tokens: 40 };
const REQUEST_COST = 0.16;
const PACK_LIMIT = 1;
const DIRECT_UPSTREAM_NAME = `upstream/acme-smart/${UPSTREAM_MODEL_ID}`;

describe('Overlapping Model Allowances at inference (e2e)', () => {
  let app: NestNodeApplication;
  let chatClient: ChatClient;
  let db: Database;
  let worker: TestingModule;
  let upstream: FakeUpstream;
  let usageQueue: Queue;
  let adaCookie: string;
  let smartId: string;
  let fastId: string;
  let frontierGroupId: string;
  let everythingGroupId: string;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    chatClient = await startChatClient(app);
    usageQueue = app.get<Queue>(getQueueToken(USAGE_QUEUE));
    await usageQueue.obliterate({ force: true });
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    upstream = await FakeUpstream.start();
  });

  beforeEach(async () => {
    upstream.reset();
    await untilUsageQueueIsDrained(usageQueue);
    await deleteAllUpstreamData(app, worker);
    await truncateTables(
      app,
      sql.raw('integrations, api_keys, model_groups, models, usage_logs'),
      worker,
    );
    ({ modelId: smartId } = await insertOpenAiChatModel(app, db, {
      modelName: 'smart',
      baseUrl: upstream.baseUrl,
    }));
    await db.update(upstreamModels).set({
      inputPrice: PRICE_PER_MILLION_TOKENS,
      outputPrice: PRICE_PER_MILLION_TOKENS,
      cacheReadPrice: PRICE_PER_MILLION_TOKENS,
    });
    [{ id: fastId }] = await db.insert(models).values({ name: 'fast' }).returning();
    frontierGroupId = await insertModelGroup(app, db, 'frontier', [smartId]);
    everythingGroupId = await insertModelGroup(app, db, 'everything', [smartId, fastId]);
    await app.get(SnapshotService).changed();
    adaCookie = await setUpFirstUser(app, ADA);
  });

  afterAll(async () => {
    await upstream.close();
    await worker.close();
    await usageQueue.obliterate({ force: true });
    await chatClient.stop();
    await app.close();
  });

  function newKey(options: object = {}) {
    return createApiKey(app, adaCookie, {
      name: 'CI',
      allowedModelIds: [smartId, fastId],
      allowedModelGroupIds: [frontierGroupId, everythingGroupId],
      ...options,
    });
  }

  function chat(key: string, model = 'smart') {
    return chatClient
      .post('/v1/chat/completions')
      .set('Authorization', `Bearer ${key}`)
      .send({ model, messages: [{ role: 'user', content: 'Hello' }] });
  }

  async function usageLogsOf(keyId: string): Promise<UsageLogSummary[]> {
    const listed = await request(app.getHttpServer())
      .get('/api/usage')
      .query({ apiKeyId: keyId })
      .set('Cookie', adaCookie)
      .expect(200);
    return listed.body.items;
  }

  async function chargedAllowanceOf(
    keyId: string,
    key: string,
    model = 'smart',
  ): Promise<string | null> {
    const answer: Record<string, unknown> = JSON.parse(
      openAiChatFixture('upstream-response-tool-call.json'),
    );
    upstream.reply({ kind: 'json', status: 200, body: { ...answer, usage: REPORTED_USAGE } });
    await chat(key, model).expect(200);
    await untilUsageQueueIsDrained(usageQueue);
    const [latest] = await usageLogsOf(keyId);
    return latest.modelAllowanceId;
  }

  async function spentOf(keyId: string): Promise<{ key: number; allowances: number[] }> {
    const listed = await request(app.getHttpServer())
      .get('/api/api-keys')
      .set('Cookie', adaCookie)
      .expect(200);
    const found = listed.body.find((candidate: { id: string }) => candidate.id === keyId);
    return {
      key: found.spent,
      allowances: found.modelAllowances.map((allowance: { spent: number }) => allowance.spent),
    };
  }

  function exhaust(allowanceId: string): Promise<void> {
    return setModelAllowanceSpent(app, db, allowanceId, PACK_LIMIT);
  }

  it('spills over from the most specific Model Allowance to the broadest, then refuses naming the last', async () => {
    const { id, key } = await newKey();
    const broadGroup = await insertModelAllowance(app, db, id, {
      label: 'Everything bundle',
      modelGroupIds: [frontierGroupId, everythingGroupId],
      spendLimit: PACK_LIMIT,
    });
    const narrowGroup = await insertModelAllowance(app, db, id, {
      modelGroupIds: [frontierGroupId],
      spendLimit: PACK_LIMIT,
    });
    const broadDirect = await insertModelAllowance(app, db, id, {
      modelIds: [smartId, fastId],
      spendLimit: PACK_LIMIT,
    });
    const narrowDirect = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
    });

    expect(await chargedAllowanceOf(id, key)).toBe(narrowDirect);
    await exhaust(narrowDirect);
    expect(await chargedAllowanceOf(id, key)).toBe(broadDirect);
    await exhaust(broadDirect);
    expect(await chargedAllowanceOf(id, key)).toBe(narrowGroup);
    await exhaust(narrowGroup);
    expect(await chargedAllowanceOf(id, key)).toBe(broadGroup);
    await exhaust(broadGroup);
    const refused = await chat(key).expect(402);
    await untilUsageQueueIsDrained(usageQueue);

    expect(refused.body.error).toMatchObject({
      code: 'model_allowance_spend_limit_reached',
      modelAllowanceId: broadGroup,
    });
    expect((await usageLogsOf(id))[0]).toMatchObject({
      httpStatus: 402,
      modelAllowanceId: broadGroup,
      modelAllowanceLabel: 'Everything bundle',
    });
  });

  it('orders equally specific Model Allowances by priority, unset last, then by creation', async () => {
    const { id, key } = await newKey();
    const newerUnset = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
      createdAt: new Date('2026-02-01T00:00:00Z'),
    });
    const olderUnset = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    const later = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
      priority: 5,
    });
    const first = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
      priority: -1,
    });

    expect(await chargedAllowanceOf(id, key)).toBe(first);
    await exhaust(first);
    expect(await chargedAllowanceOf(id, key)).toBe(later);
    await exhaust(later);
    expect(await chargedAllowanceOf(id, key)).toBe(olderUnset);
    await exhaust(olderUnset);
    expect(await chargedAllowanceOf(id, key)).toBe(newerUnset);
  });

  it('charges the Model Allowance with fewer Model Groups first when only groups match', async () => {
    const { id, key } = await newKey();
    const broad = await insertModelAllowance(app, db, id, {
      modelGroupIds: [frontierGroupId, everythingGroupId],
      spendLimit: PACK_LIMIT,
    });
    const narrow = await insertModelAllowance(app, db, id, {
      modelGroupIds: [everythingGroupId],
      spendLimit: PACK_LIMIT,
    });

    expect(await chargedAllowanceOf(id, key)).toBe(narrow);
    await exhaust(narrow);
    expect(await chargedAllowanceOf(id, key)).toBe(broad);
  });

  it('in cap mode serves Direct Upstream Access past exhausted Model Allowances, under the key limits', async () => {
    const { id, key } = await newKey({ spendLimit: 10, directUpstreamAccess: true });
    const bundle = await insertModelAllowance(app, db, id, {
      modelGroupIds: [frontierGroupId],
      spendLimit: PACK_LIMIT,
    });
    const pack = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
    });
    await exhaust(pack);
    await exhaust(bundle);
    await chat(key).expect(402);

    expect(await chargedAllowanceOf(id, key, DIRECT_UPSTREAM_NAME)).toBeNull();
    expect((await spentOf(id)).key).toBeCloseTo(REQUEST_COST);
  });

  it('stops spilling over at a Model Allowance with no Spend Limit', async () => {
    const { id, key } = await newKey();
    await insertModelAllowance(app, db, id, {
      modelGroupIds: [frontierGroupId],
      spendLimit: PACK_LIMIT,
    });
    const unlimited = await insertModelAllowance(app, db, id, { modelIds: [smartId, fastId] });
    const exhausted = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
    });
    await exhaust(exhausted);

    expect(await chargedAllowanceOf(id, key)).toBe(unlimited);
    expect(await chargedAllowanceOf(id, key)).toBe(unlimited);
  });

  it('in cap mode charges the key beside the Model Allowance a request spilled over to', async () => {
    const { id, key } = await newKey({ spendLimit: 10 });
    const bundle = await insertModelAllowance(app, db, id, {
      modelGroupIds: [frontierGroupId],
      spendLimit: PACK_LIMIT,
    });
    const pack = await insertModelAllowance(app, db, id, {
      modelIds: [smartId],
      spendLimit: PACK_LIMIT,
    });
    await exhaust(pack);

    expect(await chargedAllowanceOf(id, key)).toBe(bundle);
    const spent = await spentOf(id);
    expect(spent.key).toBeCloseTo(REQUEST_COST);
    expect(spent.allowances[0]).toBeCloseTo(REQUEST_COST);
    expect(spent.allowances[1]).toBe(PACK_LIMIT);
  });

  describe('spendLimitMode = fallback', () => {
    it('spills over across Model Allowances, then to the key, charging only the tier that served', async () => {
      const { id, key } = await newKey({ spendLimit: 10, spendLimitMode: 'fallback' });
      const bundle = await insertModelAllowance(app, db, id, {
        modelGroupIds: [frontierGroupId],
        spendLimit: PACK_LIMIT,
      });
      const pack = await insertModelAllowance(app, db, id, {
        modelIds: [smartId],
        spendLimit: PACK_LIMIT,
      });
      await exhaust(pack);

      expect(await chargedAllowanceOf(id, key)).toBe(bundle);
      const afterBundle = await spentOf(id);
      expect(afterBundle.key).toBe(0);
      expect(afterBundle.allowances[0]).toBeCloseTo(REQUEST_COST);
      await exhaust(bundle);
      expect(await chargedAllowanceOf(id, key)).toBeNull();
      expect((await spentOf(id)).key).toBeCloseTo(REQUEST_COST);
      expect((await usageLogsOf(id))[0].modelAllowanceLabel).toBeNull();
    });

    it('charges Direct Upstream Access to the key while matching Model Allowances have room', async () => {
      const { id, key } = await newKey({
        spendLimit: 10,
        spendLimitMode: 'fallback',
        directUpstreamAccess: true,
      });
      await insertModelAllowance(app, db, id, {
        modelGroupIds: [frontierGroupId],
        spendLimit: PACK_LIMIT,
      });
      await insertModelAllowance(app, db, id, { modelIds: [smartId], spendLimit: PACK_LIMIT });

      expect(await chargedAllowanceOf(id, key, DIRECT_UPSTREAM_NAME)).toBeNull();
      expect(await spentOf(id)).toEqual({
        key: expect.closeTo(REQUEST_COST),
        allowances: [0, 0],
      });
    });

    it('refuses a Response Cache hit once its Model Allowances and the key are spent out', async () => {
      const { id, key } = await newKey({
        spendLimit: 0,
        spendLimitMode: 'fallback',
        responseCache: true,
      });
      const bundle = await insertModelAllowance(app, db, id, {
        modelGroupIds: [frontierGroupId],
        spendLimit: PACK_LIMIT,
      });
      const pack = await insertModelAllowance(app, db, id, {
        modelIds: [smartId],
        spendLimit: PACK_LIMIT,
      });
      expect(await chargedAllowanceOf(id, key)).toBe(pack);
      await chat(key).expect(200);
      expect(upstream.requests).toHaveLength(1);
      await exhaust(pack);
      await exhaust(bundle);

      const refused = await chat(key).expect(402);

      expect(refused.body.error).toMatchObject({ code: 'spend_limit_reached' });
      expect(upstream.requests).toHaveLength(1);
    });

    it('refuses once every matching Model Allowance is exhausted and the key has no budget', async () => {
      const { id, key } = await newKey({ spendLimit: 0, spendLimitMode: 'fallback' });
      const bundle = await insertModelAllowance(app, db, id, {
        modelGroupIds: [frontierGroupId],
        spendLimit: PACK_LIMIT,
      });
      const pack = await insertModelAllowance(app, db, id, {
        modelIds: [smartId],
        spendLimit: PACK_LIMIT,
      });
      await exhaust(pack);
      await exhaust(bundle);

      const refused = await chat(key).expect(402);

      expect(refused.body.error).toMatchObject({ code: 'spend_limit_reached' });
    });
  });
});
