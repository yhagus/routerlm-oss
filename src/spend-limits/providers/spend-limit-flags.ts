import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { apiKeyAllowances, apiKeys } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { RedisConnection } from '@/redis/providers/redis-connection';

const FLAG_KEY_PREFIX = 'routerlm:spend-limit-reached:';
const ALLOWANCE_FLAG_KEY_PREFIX = 'routerlm:model-allowance-spend-limit-reached:';
const REACHED = '1';
const NOT_REACHED = '0';
const FLAG_TTL_SECONDS = 600;

@Injectable()
export class SpendLimitFlags {
  private readonly logger = new Logger(SpendLimitFlags.name);
  private readonly redis: Redis;

  constructor(
    @InjectDrizzle() private readonly db: Database,
    connection: RedisConnection,
  ) {
    this.redis = connection.client;
  }

  async isReached(apiKeyId: string): Promise<boolean> {
    if ((await this.readFlag(apiKeyId)) === NOT_REACHED) {
      return false;
    }
    return this.recompute(apiKeyId);
  }

  async recompute(apiKeyId: string): Promise<boolean> {
    const [spend] = await this.db
      .select({ isReached: sql<boolean | null>`${apiKeys.spent} >= ${apiKeys.spendLimit}` })
      .from(apiKeys)
      .where(eq(apiKeys.id, apiKeyId));
    const isReached = spend?.isReached === true;
    await this.writeFlagOf(spendLimitFlagKeyOf(apiKeyId), isReached, {
      what: 'API Key',
      id: apiKeyId,
    });
    return isReached;
  }

  async isAllowanceReached(allowanceId: string): Promise<boolean> {
    if ((await this.readFlagOf(allowanceFlagKeyOf(allowanceId))) === NOT_REACHED) {
      return false;
    }
    return this.recomputeAllowance(allowanceId);
  }

  async recomputeAllowance(allowanceId: string): Promise<boolean> {
    const [spend] = await this.db
      .select({
        isReached: sql<boolean | null>`${apiKeyAllowances.spent} >= ${apiKeyAllowances.spendLimit}`,
      })
      .from(apiKeyAllowances)
      .where(eq(apiKeyAllowances.id, allowanceId));
    const isReached = spend?.isReached === true;
    await this.writeFlagOf(allowanceFlagKeyOf(allowanceId), isReached, {
      what: 'Model Allowance',
      id: allowanceId,
    });
    return isReached;
  }

  async forgetAllowance(allowanceId: string): Promise<void> {
    try {
      await this.redis.del(allowanceFlagKeyOf(allowanceId));
    } catch (error) {
      this.logger.warn(
        `Could not clear the Spend Limit flag of Model Allowance ${allowanceId}: ${String(error)}`,
      );
    }
  }

  async write(apiKeyId: string, isReached: boolean): Promise<void> {
    await this.writeFlagOf(spendLimitFlagKeyOf(apiKeyId), isReached, {
      what: 'API Key',
      id: apiKeyId,
    });
  }

  async writeAllowance(allowanceId: string, isReached: boolean): Promise<void> {
    await this.writeFlagOf(allowanceFlagKeyOf(allowanceId), isReached, {
      what: 'Model Allowance',
      id: allowanceId,
    });
  }

  private async writeFlagOf(
    key: string,
    isReached: boolean,
    owner: { what: string; id: string },
  ): Promise<void> {
    try {
      await this.redis.set(key, isReached ? REACHED : NOT_REACHED, 'EX', FLAG_TTL_SECONDS);
    } catch (error) {
      this.logger.warn(
        `Could not write the Spend Limit flag of ${owner.what} ${owner.id}: ${String(error)}`,
      );
    }
  }

  private async readFlag(apiKeyId: string): Promise<string | null> {
    return this.readFlagOf(spendLimitFlagKeyOf(apiKeyId));
  }

  private async readFlagOf(key: string): Promise<string | null> {
    try {
      return await this.redis.get(key);
    } catch {
      return null;
    }
  }
}

export function spendLimitFlagKeyOf(apiKeyId: string): string {
  return FLAG_KEY_PREFIX + apiKeyId;
}

export function allowanceFlagKeyOf(allowanceId: string): string {
  return ALLOWANCE_FLAG_KEY_PREFIX + allowanceId;
}
