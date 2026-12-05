import { Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { BackgroundWork } from '@/libs/providers/background-work';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  type AffinityBinding,
  type AffinityChoice,
  promptCacheReadingOf,
} from '@/inference/models/affinity';
import { affinityRedisKeyOf, storedAffinityOf } from '@/inference/models/affinity-keys';
import { conversationIdOf } from '@/inference/models/conversation-fingerprint';
import type { TokenUsage } from '@/inference/models/internal-format';
import type { StoredAffinity } from '@/inference/schemas/affinity.schema';

const MS_PER_MINUTE = 60_000;
const NOT_REPORTED = '';

export const WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT = `
local stored = cjson.decode(ARGV[1])
local totals = cjson.null
local previous = redis.call('GET', KEYS[1])
if previous then
  local isDecoded, previousStored = pcall(cjson.decode, previous)
  if isDecoded and type(previousStored) == 'table' and type(previousStored.promptCache) == 'table' then
    totals = previousStored.promptCache
  end
end
local inputTokens = tonumber(ARGV[3])
if inputTokens then
  local cacheReadTokens = tonumber(ARGV[4])
  if totals == cjson.null then
    totals = { inputTokens = 0, cacheReadTokens = 0, isBroken = false }
  end
  if cacheReadTokens == 0 and totals.cacheReadTokens > 0 then
    totals.isBroken = true
  elseif cacheReadTokens and cacheReadTokens > 0 then
    totals.isBroken = false
  end
  totals.inputTokens = totals.inputTokens + inputTokens
  totals.cacheReadTokens = totals.cacheReadTokens + (cacheReadTokens or 0)
end
stored.promptCache = totals
redis.call('SET', KEYS[1], cjson.encode(stored), 'PX', ARGV[2])`;
const WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT_KEY_COUNT = 1;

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

  record(binding: AffinityBinding, choice: AffinityChoice, usage: TokenUsage | null): void {
    this.backgroundWork.run(this.write(binding, choice, usage));
  }

  private async write(
    binding: AffinityBinding,
    choice: AffinityChoice,
    usage: TokenUsage | null,
  ): Promise<void> {
    const idleMs = this.snapshot.current.affinityIdleMinutes * MS_PER_MINUTE;
    const now = Date.now();
    const reading = promptCacheReadingOf(usage);
    const stored: Omit<StoredAffinity, 'promptCache'> = {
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
      await this.redis.eval(
        WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT,
        WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT_KEY_COUNT,
        affinityRedisKeyOf(binding.key),
        JSON.stringify(stored),
        idleMs,
        reading?.inputTokens ?? NOT_REPORTED,
        reading?.cacheReadTokens ?? NOT_REPORTED,
      );
    } catch (error) {
      this.logger.warn(`Affinity not recorded: ${String(error)}`);
    }
  }
}
