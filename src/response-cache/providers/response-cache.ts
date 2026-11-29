import { setImmediate as afterCurrentTurn } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';
import type { FinishReason } from '@/db/schemas';
import type { TokenUsage } from '@/inference/models/internal-format';
import { RedisConnection } from '@/redis/providers/redis-connection';
import {
  type CachedAnswer,
  cachedAnswerSchema,
  KEPT_FINISH_REASONS,
} from '@/response-cache/schemas/cached-answer.schema';
import {
  responseCacheKeyOf,
  responseCacheKeyPatternOf,
} from '@/response-cache/models/response-cache-keys';
import type { ResponseCacheQuestion } from '@/response-cache/models/response-cache-question';
import { ResponseCacheCipher } from './response-cache-cipher';

export const MAX_CACHED_ANSWER_BYTES = 1_048_576;
const SCAN_BATCH_SIZE = 100;

export interface AnsweredRequest {
  body: string;
  usage: TokenUsage | null;
  finishReason: FinishReason | null;
  toolCallCount: number;
}

@Injectable()
export class ResponseCache {
  private readonly logger = new Logger(ResponseCache.name);

  constructor(
    private readonly redis: RedisConnection,
    private readonly cipher: ResponseCacheCipher,
  ) {}

  async lookup({ apiKeyId, material }: ResponseCacheQuestion): Promise<CachedAnswer | null> {
    const key = responseCacheKeyOf(apiKeyId, this.cipher.entryIdOf(material));
    let sealed: Buffer | null;
    try {
      sealed = await this.redis.client.getBuffer(key);
    } catch (error) {
      this.logger.warn(`Could not read a Response Cache entry: ${String(error)}`);
      return null;
    }
    if (sealed === null) {
      return null;
    }
    const plaintext = this.cipher.open(material, sealed);
    return plaintext === null ? null : cachedAnswerOf(plaintext);
  }

  async keep(
    { apiKeyId, material }: ResponseCacheQuestion,
    answered: AnsweredRequest,
    ttlSeconds: number,
  ): Promise<void> {
    await afterCurrentTurn();
    const answer = keptAnswerOf(answered);
    if (answer === null) {
      return;
    }
    const plaintext = Buffer.from(JSON.stringify(answer), 'utf8');
    if (plaintext.byteLength > MAX_CACHED_ANSWER_BYTES) {
      return;
    }
    const key = responseCacheKeyOf(apiKeyId, this.cipher.entryIdOf(material));
    try {
      await this.redis.client.set(key, this.cipher.seal(material, plaintext), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(`Could not keep a Response Cache entry: ${String(error)}`);
    }
  }

  async clear(apiKeyId: string): Promise<void> {
    try {
      const stream = this.redis.client.scanStream({
        match: responseCacheKeyPatternOf(apiKeyId),
        count: SCAN_BATCH_SIZE,
      });
      for await (const keys of stream) {
        await this.unlinkAll(keys);
      }
    } catch (error) {
      this.logger.warn(`Could not clear the Response Cache of an API Key: ${String(error)}`);
    }
  }

  private async unlinkAll(keys: unknown): Promise<void> {
    if (!Array.isArray(keys) || keys.length === 0) {
      return;
    }
    await this.redis.client.unlink(...keys.map(String));
  }
}

function keptAnswerOf({
  body,
  usage,
  finishReason,
  toolCallCount,
}: AnsweredRequest): CachedAnswer | null {
  const keptFinishReason = KEPT_FINISH_REASONS.find((kept) => kept === finishReason);
  if (keptFinishReason === undefined) {
    return null;
  }
  return { body, usage, finishReason: keptFinishReason, toolCallCount };
}

function cachedAnswerOf(plaintext: Buffer): CachedAnswer | null {
  try {
    const parsed = cachedAnswerSchema.safeParse(JSON.parse(plaintext.toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
