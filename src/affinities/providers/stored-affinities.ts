import { Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { AFFINITY_KEY_PREFIX, storedAffinityOf } from '@/inference/models/affinity-keys';
import type { StoredAffinity } from '@/inference/schemas/affinity.schema';

const SCAN_BATCH_SIZE = 500;
const SCAN_DONE_CURSOR = '0';

@Injectable()
export class StoredAffinities {
  private readonly redis: Redis;

  constructor(connection: RedisConnection) {
    this.redis = connection.client;
  }

  async all(): Promise<StoredAffinity[]> {
    const affinities: StoredAffinity[] = [];
    let cursor = SCAN_DONE_CURSOR;
    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        `${AFFINITY_KEY_PREFIX}*`,
        'COUNT',
        SCAN_BATCH_SIZE,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        for (const value of await this.redis.mget(keys)) {
          const stored = storedAffinityOf(value);
          if (stored) {
            affinities.push(stored);
          }
        }
      }
    } while (cursor !== SCAN_DONE_CURSOR);
    return affinities;
  }
}
