import { Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { BackgroundWork } from '@/libs/providers/background-work';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import type { AffinityBinding, AffinityChoice } from '@/inference/models/affinity';
import { affinityRedisKeyOf, storedAffinityOf } from '@/inference/models/affinity-keys';
import { conversationIdOf } from '@/inference/models/conversation-fingerprint';
import type { StoredAffinity } from '@/inference/schemas/affinity.schema';

const MS_PER_MINUTE = 60_000;

@Injectable()
export class AffinityStore {
  private readonly logger = new Logger(AffinityStore.name);
  private readonly redis: Redis;

  constructor(
    connection: RedisConnection,
    private readonly snapshot: SnapshotService,
    private readonly backgroundWork: BackgroundWork,
  ) {
    this.redis = connection.client;
  }

  async movedAccountIds(bindings: AffinityBinding[]): Promise<Map<string, string>> {
    const movedAccountIds = new Map<string, string>();
    if (bindings.length === 0) {
      return movedAccountIds;
    }
    let values: (string | null)[];
    try {
      values = await this.redis.mget(bindings.map((binding) => affinityRedisKeyOf(binding.key)));
    } catch (error) {
      this.logger.warn(`Affinity not read, using home Provider Accounts: ${String(error)}`);
      return movedAccountIds;
    }
    bindings.forEach((binding, index) => {
      const stored = storedAffinityOf(values[index] ?? null);
      if (stored?.state === 'moved') {
        movedAccountIds.set(binding.key, stored.providerAccountId);
      }
    });
    return movedAccountIds;
  }

  record(binding: AffinityBinding, choice: AffinityChoice): void {
    this.backgroundWork.run(this.write(binding, choice));
  }

  private async write(binding: AffinityBinding, choice: AffinityChoice): Promise<void> {
    const idleMs = this.snapshot.current.affinityIdleMinutes * MS_PER_MINUTE;
    const now = Date.now();
    const stored: StoredAffinity = {
      owner: binding.owner,
      upstreamModelId: binding.upstreamModelId,
      conversationId:
        binding.conversationFingerprint === null
          ? null
          : conversationIdOf(binding.conversationFingerprint),
      providerAccountId: choice.providerAccountId,
      state: choice.state,
      lastUsedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + idleMs).toISOString(),
    };
    try {
      await this.redis.set(affinityRedisKeyOf(binding.key), JSON.stringify(stored), 'PX', idleMs);
    } catch (error) {
      this.logger.warn(`Affinity not recorded: ${String(error)}`);
    }
  }
}
