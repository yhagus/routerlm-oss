import type { NestNodeApplication } from '@nestjs/platform-node';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { apiKeys } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { storedSpendLimitFlag } from '@tests/support/redis-state';
import { truncateTables } from '@tests/support/truncate';
import { workspaceOwnerId } from '@tests/support/workspace-owner';

const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = `/${(process.pid % 15) + 1}`;
process.env.REDIS_URL = redisUrl.toString();
const { createTestApp } = await import('@tests/support/test-app');

const REACHED_FLAG = '1';
const NOT_REACHED_FLAG = '0';

describe('Chat engine internal API (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;

  beforeAll(async () => {
    ({ app, db } = await createTestApp(undefined, { role: 'inference' }));
  });

  beforeEach(async () => {
    await truncateTables(app, sql.raw('api_keys'));
  });

  afterAll(async () => {
    await app.close();
  });

  async function insertApiKey(spending: { spent: number; spendLimit: number }): Promise<string> {
    const [{ id }] = await db
      .insert(apiKeys)
      .values({
        userId: await workspaceOwnerId(app),
        name: 'CI',
        keyId: 'ci',
        hash: 'hash-ci',
        ...spending,
      })
      .returning({ id: apiKeys.id });
    return id;
  }

  function recomputeSpendLimitFlag(apiKeyId: string): request.Test {
    return request(app.getHttpServer()).post(
      `/internal/chat-engine/api-keys/${apiKeyId}/spend-limit-flag`,
    );
  }

  it('recomputes a missing Spend Limit flag and answers that the Spend Limit is reached', async () => {
    const apiKeyId = await insertApiKey({ spent: 5, spendLimit: 5 });

    const response = await recomputeSpendLimitFlag(apiKeyId).expect(200);

    expect(response.body).toEqual({ isReached: true });
    expect(await storedSpendLimitFlag(app, apiKeyId)).toBe(REACHED_FLAG);
  });

  it('answers that the Spend Limit is not reached for a key under it', async () => {
    const apiKeyId = await insertApiKey({ spent: 1, spendLimit: 5 });

    const response = await recomputeSpendLimitFlag(apiKeyId).expect(200);

    expect(response.body).toEqual({ isReached: false });
    expect(await storedSpendLimitFlag(app, apiKeyId)).toBe(NOT_REACHED_FLAG);
  });
});
