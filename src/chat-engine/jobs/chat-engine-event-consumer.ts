import { randomUUID } from 'node:crypto';
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { Redis } from 'ioredis';
import {
  CHAT_ENGINE_EVENT_FIELD,
  CHAT_ENGINE_EVENTS_GROUP,
  CHAT_ENGINE_EVENTS_STREAM,
  type ChatEngineEventKind,
  chatEngineEventOf,
  type KnownChatEngineEvent,
  PROVIDER_ACCOUNT_DISABLE_EVENT_KIND,
  PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
  PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
  USAGE_LOG_EVENT_KIND,
} from '@/chat-engine/models/chat-engine-events';
import type { ProviderAccountFailurePayload } from '@/chat-engine/schemas/chat-engine-event.schema';
import { AppliedChatEngineEvents } from '@/chat-engine/providers/applied-chat-engine-events';
import { ReadProviderAccountQuotaCommand } from '@/quota-meters/commands/impl/read-provider-account-quota.command';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { disabledReasonOf } from '@/upstream/models/disabled-reason';
import { ProviderAccountHealth } from '@/upstream/providers/provider-account-health';
import { UsageWriter } from '@/usage/providers/usage-writer';

const READ_COUNT = 100;
const READ_BLOCK_MS = 1000;
const STALE_IDLE_MS = 60_000;
const RECLAIM_INTERVAL_MS = 30_000;
const MAX_DELIVERIES = 5;
const RETRY_DELAY_MS = 1000;
const MISSING_GROUP_ERROR = 'NOGROUP';
const EXISTING_GROUP_ERROR = 'BUSYGROUP';

interface StreamEntry {
  streamId: string;
  serializedEvent: string | null;
}

@Injectable()
export class ChatEngineEventConsumer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ChatEngineEventConsumer.name);
  private readonly reader: Redis;
  private readonly consumerName = randomUUID();
  private isStopping = false;
  private hasGroup = false;
  private lastReclaimAt = 0;
  private consuming: Promise<void> = Promise.resolve();

  constructor(
    redis: RedisConnection,
    private readonly usageWriter: UsageWriter,
    private readonly providerAccountHealth: ProviderAccountHealth,
    private readonly commandBus: CommandBus,
    private readonly appliedEvents: AppliedChatEngineEvents,
  ) {
    this.reader = redis.createBlockingConnection();
  }

  onApplicationBootstrap(): void {
    this.consuming = this.consume();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    this.reader.disconnect();
    await this.consuming;
  }

  private async consume(): Promise<void> {
    while (!this.isStopping) {
      try {
        await this.createGroupOnce();
        await this.reclaimStaleEventsWhenDue();
        for (const entry of await this.readNewEvents()) {
          await this.handle(entry);
        }
      } catch (error) {
        if (this.isStopping) return;
        if (String(error).includes(MISSING_GROUP_ERROR)) this.hasGroup = false;
        this.logger.warn(`Reading chat engine events failed: ${String(error)}`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  }

  private async createGroupOnce(): Promise<void> {
    if (this.hasGroup) return;
    try {
      await this.reader.xgroup(
        'CREATE',
        CHAT_ENGINE_EVENTS_STREAM,
        CHAT_ENGINE_EVENTS_GROUP,
        '0',
        'MKSTREAM',
      );
    } catch (error) {
      if (!String(error).includes(EXISTING_GROUP_ERROR)) throw error;
    }
    this.hasGroup = true;
  }

  private async readNewEvents(): Promise<StreamEntry[]> {
    const read: unknown = await this.reader.xreadgroup(
      'GROUP',
      CHAT_ENGINE_EVENTS_GROUP,
      this.consumerName,
      'COUNT',
      READ_COUNT,
      'BLOCK',
      READ_BLOCK_MS,
      'STREAMS',
      CHAT_ENGINE_EVENTS_STREAM,
      '>',
    );
    if (!Array.isArray(read)) return [];
    return read.flatMap((stream: unknown) =>
      Array.isArray(stream) ? streamEntriesOf(stream[1]) : [],
    );
  }

  private async reclaimStaleEventsWhenDue(): Promise<void> {
    if (Date.now() - this.lastReclaimAt < RECLAIM_INTERVAL_MS) return;
    this.lastReclaimAt = Date.now();
    const pending: unknown = await this.reader.xpending(
      CHAT_ENGINE_EVENTS_STREAM,
      CHAT_ENGINE_EVENTS_GROUP,
      'IDLE',
      STALE_IDLE_MS,
      '-',
      '+',
      READ_COUNT,
    );
    for (const { streamId, deliveries } of pendingEntriesOf(pending)) {
      if (deliveries >= MAX_DELIVERIES) {
        this.logger.error(
          `Dropping chat engine event ${streamId} after ${deliveries} failed deliveries`,
        );
        await this.acknowledge(streamId);
        continue;
      }
      const claimed: unknown = await this.reader.xclaim(
        CHAT_ENGINE_EVENTS_STREAM,
        CHAT_ENGINE_EVENTS_GROUP,
        this.consumerName,
        STALE_IDLE_MS,
        streamId,
      );
      for (const entry of streamEntriesOf(claimed)) {
        await this.handle(entry);
      }
    }
  }

  private readonly applyEventOfKind: {
    [Kind in ChatEngineEventKind]: (event: KnownChatEngineEvent<Kind>) => Promise<void>;
  } = {
    [USAGE_LOG_EVENT_KIND]: ({ payload }) => this.usageWriter.writeUsage(payload),
    [PROVIDER_ACCOUNT_FAILURE_EVENT_KIND]: ({ id, payload }) =>
      this.appliedEvents.applyOnce(id, () =>
        this.providerAccountHealth.recordFailure(payload.providerAccountId, payload.lastError),
      ),
    [PROVIDER_ACCOUNT_DISABLE_EVENT_KIND]: ({ id, payload }) =>
      this.appliedEvents.applyOnce(id, () =>
        this.providerAccountHealth.disable(
          payload.providerAccountId,
          disabledReasonOf(payload.cause, payload.upstreamStatus),
          payload.lastError,
        ),
      ),
    [PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND]: ({ id, payload }) =>
      this.appliedEvents.applyOnce(id, () => this.recordExhaustionAndReadQuota(payload)),
  };

  private async handle({ streamId, serializedEvent }: StreamEntry): Promise<void> {
    const event =
      serializedEvent === null
        ? { kind: 'malformed' as const }
        : chatEngineEventOf(serializedEvent);
    if (event.kind === 'malformed') {
      this.logger.warn(`Skipping malformed chat engine event ${streamId}`);
    } else if (event.kind === 'unsupported') {
      this.logger.warn(`Skipping chat engine event ${event.id}: unsupported ${event.reason}`);
    } else {
      try {
        await this.apply(event);
      } catch (error) {
        this.logger.error(
          `Chat engine event ${streamId} failed and will be retried: ${String(error)}`,
        );
        return;
      }
    }
    await this.acknowledge(streamId);
  }

  private apply<Kind extends ChatEngineEventKind>(
    event: KnownChatEngineEvent<Kind>,
  ): Promise<void> {
    return this.applyEventOfKind[event.kind](event);
  }

  private async recordExhaustionAndReadQuota({
    providerAccountId,
    lastError,
  }: ProviderAccountFailurePayload): Promise<void> {
    await this.providerAccountHealth.recordFailure(providerAccountId, lastError);
    try {
      await this.commandBus.execute(new ReadProviderAccountQuotaCommand(providerAccountId));
    } catch (error) {
      this.logger.warn(
        `Quota of Exhausted Provider Account ${providerAccountId} not read: ${String(error)}`,
      );
    }
  }

  private async acknowledge(streamId: string): Promise<void> {
    await this.reader.xack(CHAT_ENGINE_EVENTS_STREAM, CHAT_ENGINE_EVENTS_GROUP, streamId);
  }
}

function streamEntriesOf(entries: unknown): StreamEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') return [];
    return [{ streamId: entry[0], serializedEvent: eventFieldOf(entry[1]) }];
  });
}

function eventFieldOf(fields: unknown): string | null {
  if (!Array.isArray(fields)) return null;
  const index = fields.indexOf(CHAT_ENGINE_EVENT_FIELD);
  const value: unknown = index % 2 === 0 ? fields[index + 1] : undefined;
  return typeof value === 'string' ? value : null;
}

function pendingEntriesOf(pending: unknown): { streamId: string; deliveries: number }[] {
  if (!Array.isArray(pending)) return [];
  return pending.flatMap((entry: unknown) => {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[3] !== 'number') {
      return [];
    }
    return [{ streamId: entry[0], deliveries: entry[3] }];
  });
}
