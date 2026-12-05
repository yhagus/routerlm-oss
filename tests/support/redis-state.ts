import type { INestApplicationContext } from '@nestjs/common';
import { THROTTLE_KEY_PREFIX } from '@/libs/providers/redis-throttler-storage';
import { AFFINITY_KEY_PREFIX, storedAffinityOf } from '@/inference/models/affinity-keys';
import { CONCURRENCY_KEY_PREFIX } from '@/inference/models/concurrency-keys';
import type { StoredAffinity } from '@/inference/schemas/affinity.schema';
import { RedisConnection } from '@/redis/providers/redis-connection';
import {
  RESPONSE_CACHE_KEY_PREFIX,
  responseCacheKeyPatternOf,
} from '@/response-cache/models/response-cache-keys';
import {
  allowanceFlagKeyOf,
  spendLimitFlagKeyOf,
} from '@/spend-limits/providers/spend-limit-flags';
import { COOLDOWN_KEY_PREFIX, COOLDOWN_VALUE_SEPARATOR } from '@/upstream/providers/cooldown-store';

export async function forgetThrottleCounts(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(`${THROTTLE_KEY_PREFIX}*`);
  if (keys.length > 0) await client.del(...keys);
}

export async function startCooldownElsewhere(
  app: INestApplicationContext,
  providerAccountId: string,
  endsAt: number,
): Promise<void> {
  await app
    .get(RedisConnection)
    .client.set(
      COOLDOWN_KEY_PREFIX + providerAccountId,
      `${endsAt}${COOLDOWN_VALUE_SEPARATOR}rate_limited`,
      'PX',
      Math.max(endsAt - Date.now(), 1),
    );
}

export async function endCooldownElsewhere(
  app: INestApplicationContext,
  providerAccountId: string,
): Promise<void> {
  await app.get(RedisConnection).client.del(COOLDOWN_KEY_PREFIX + providerAccountId);
}

export async function forgetConcurrencySlots(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(`${CONCURRENCY_KEY_PREFIX}*`);
  if (keys.length > 0) await client.del(...keys);
}

export async function forgetAffinities(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(`${AFFINITY_KEY_PREFIX}*`);
  if (keys.length > 0) await client.del(...keys);
}

export async function storedAffinities(app: INestApplicationContext): Promise<StoredAffinity[]> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(`${AFFINITY_KEY_PREFIX}*`);
  if (keys.length === 0) return [];
  const values = await client.mget(keys);
  return values.flatMap((value) => storedAffinityOf(value) ?? []);
}

export async function forgetResponseCacheEntries(app: INestApplicationContext): Promise<void> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(`${RESPONSE_CACHE_KEY_PREFIX}*`);
  if (keys.length > 0) await client.del(...keys);
}

export async function storedResponseCacheEntries(
  app: INestApplicationContext,
  apiKeyId: string,
): Promise<Buffer[]> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(responseCacheKeyPatternOf(apiKeyId));
  const values = await Promise.all(keys.map((key) => client.getBuffer(key)));
  return values.flatMap((value) => value ?? []);
}

export async function responseCacheEntryTtlSeconds(
  app: INestApplicationContext,
  apiKeyId: string,
): Promise<number[]> {
  const { client } = app.get(RedisConnection);
  const keys = await client.keys(responseCacheKeyPatternOf(apiKeyId));
  return Promise.all(keys.map((key) => client.ttl(key)));
}

export async function storedSpendLimitFlag(
  app: INestApplicationContext,
  apiKeyId: string,
): Promise<string | null> {
  const { client } = app.get(RedisConnection);
  return client.get(spendLimitFlagKeyOf(apiKeyId));
}

export async function storedModelAllowanceSpendLimitFlag(
  app: INestApplicationContext,
  modelAllowanceId: string,
): Promise<string | null> {
  const { client } = app.get(RedisConnection);
  return client.get(allowanceFlagKeyOf(modelAllowanceId));
}

export async function writeModelAllowanceSpendLimitFlag(
  app: INestApplicationContext,
  modelAllowanceId: string,
  value: string,
): Promise<void> {
  const { client } = app.get(RedisConnection);
  await client.set(allowanceFlagKeyOf(modelAllowanceId), value, 'EX', 600);
}

export async function forgetModelAllowanceSpendLimitFlag(
  app: INestApplicationContext,
  modelAllowanceId: string,
): Promise<void> {
  const { client } = app.get(RedisConnection);
  await client.del(allowanceFlagKeyOf(modelAllowanceId));
}
