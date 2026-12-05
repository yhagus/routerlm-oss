import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Subscription } from 'rxjs';
import { BackgroundWork } from '@/libs/providers/background-work';
import { RedisConnection } from '@/redis/providers/redis-connection';
import {
  PUBLISHED_SNAPSHOT_FORMAT_VERSION,
  PUBLISHED_SNAPSHOT_KEY,
  publishedSnapshotOf,
  SNAPSHOT_PUBLISHED_CHANNEL,
} from '@/snapshot/models/published-snapshot';
import type { Snapshot } from '@/snapshot/models/snapshot';
import { SnapshotService } from './snapshot.service';

@Injectable()
export class SnapshotPublisher implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SnapshotPublisher.name);
  private readonly redis: Redis;
  private reloads: Subscription | undefined;

  constructor(
    redis: RedisConnection,
    private readonly snapshotService: SnapshotService,
    private readonly backgroundWork: BackgroundWork,
  ) {
    this.redis = redis.client;
  }

  onApplicationBootstrap(): void {
    this.reloads = this.snapshotService.reloads.subscribe((snapshot) => {
      this.backgroundWork.run(this.publish(snapshot));
    });
  }

  onApplicationShutdown(): void {
    this.reloads?.unsubscribe();
  }

  private async publish(snapshot: Snapshot): Promise<void> {
    const published = JSON.stringify(publishedSnapshotOf(snapshot, new Date()));
    const announcement = JSON.stringify({
      formatVersion: PUBLISHED_SNAPSHOT_FORMAT_VERSION,
      publishId: randomUUID(),
    });
    try {
      await this.redis.set(PUBLISHED_SNAPSHOT_KEY, published);
      await this.redis.publish(SNAPSHOT_PUBLISHED_CHANNEL, announcement);
    } catch (error) {
      this.logger.warn(`The chat engine snapshot was not published: ${String(error)}`);
    }
  }
}
