import { Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { RedisConnection } from '@/redis/providers/redis-connection';

const APPLIED_EVENT_KEY_PREFIX = 'routerlm:chat-engine:applied-event:';
const CLAIM_EXPIRING_BEFORE_RECLAIM_MS = 30_000;
const APPLIED_OUTLIVING_REDELIVERIES_MS = 60 * 60_000;
const APPLYING = 'applying';
const APPLIED = 'applied';

@Injectable()
export class AppliedChatEngineEvents {
  private readonly redis: Redis;

  constructor(connection: RedisConnection) {
    this.redis = connection.client;
  }

  async applyOnce(eventId: string, apply: () => Promise<void>): Promise<void> {
    const key = APPLIED_EVENT_KEY_PREFIX + eventId;
    const isClaimed = await this.redis.set(
      key,
      APPLYING,
      'PX',
      CLAIM_EXPIRING_BEFORE_RECLAIM_MS,
      'NX',
    );
    if (isClaimed === null) return;
    try {
      await apply();
    } catch (error) {
      await this.redis.del(key);
      throw error;
    }
    await this.redis.set(key, APPLIED, 'PX', APPLIED_OUTLIVING_REDELIVERIES_MS);
  }
}
