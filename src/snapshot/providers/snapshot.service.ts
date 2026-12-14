import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueryBus } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { type Observable, ReplaySubject } from 'rxjs';
import type { Env } from '@/config/schemas/env.schema';
import type { Database } from '@/db/schemas/relations';
import { BackgroundWork } from '@/libs/providers/background-work';
import { publishPrivateUpstreamsAllowed } from '@/libs/models/private-upstreams-policy';
import { RedisConnection } from '@/redis/providers/redis-connection';
import { ShowConcurrencyWaitQuery } from '@/settings/queries/impl/show-concurrency-wait.query';
import { ShowAffinityGraceQuery } from '@/settings/queries/impl/show-affinity-grace.query';
import { ShowResponseCacheTtlQuery } from '@/settings/queries/impl/show-response-cache-ttl.query';
import { ShowAffinityIdleTimeQuery } from '@/settings/queries/impl/show-affinity-idle-time.query';
import { ShowPrivateUpstreamsQuery } from '@/settings/queries/impl/show-private-upstreams.query';
import { ShowGatewayUserAgentQuery } from '@/settings/queries/impl/show-gateway-user-agent.query';
import { ShowPromptCaptureQuery } from '@/settings/queries/impl/show-prompt-capture.query';
import { ShowTermsRiskProvidersQuery } from '@/settings/queries/impl/show-terms-risk-providers.query';
import { loadSnapshot, type SnapshotSettings } from '@/snapshot/models/load-snapshot';
import { EMPTY_SNAPSHOT, type Snapshot } from '@/snapshot/models/snapshot';

export const SNAPSHOT_CHANGED_CHANNEL = 'routerlm:snapshot-changed';

const RELOAD_INTERVAL_NAME = 'snapshot-reload';
const FIRST_RETRY_DELAY_MS = 100;
const MAX_RETRY_DELAY_MS = 5000;

@Injectable()
export class SnapshotService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SnapshotService.name);
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private readonly instanceId = randomUUID();
  private snapshot: Snapshot = EMPTY_SNAPSHOT;
  private readonly reloadedSnapshots = new ReplaySubject<Snapshot>(1);
  private lastReload: Promise<unknown> = Promise.resolve();
  private retryTimer: NodeJS.Timeout | undefined;

  constructor(
    @InjectDrizzle() private readonly db: Database,
    redis: RedisConnection,
    private readonly config: ConfigService<Env, true>,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly queryBus: QueryBus,
    private readonly backgroundWork: BackgroundWork,
  ) {
    this.publisher = redis.client;
    this.subscriber = redis.createSubscriber();
  }

  get current(): Snapshot {
    return this.snapshot;
  }

  get reloads(): Observable<Snapshot> {
    return this.reloadedSnapshots.asObservable();
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.reload();
    this.subscriber.on('message', (_channel: string, publisherId: string) => {
      if (publisherId !== this.instanceId) {
        this.backgroundWork.run(this.reload());
      }
    });
    this.subscriber.on('ready', () => this.backgroundWork.run(this.reload()));
    this.backgroundWork.run(firstConnectionAttemptOf(this.subscriber));
    this.subscriber.subscribe(SNAPSHOT_CHANGED_CHANNEL).catch((error: unknown) => {
      this.logger.warn(`Not subscribed to snapshot changes: ${String(error)}`);
    });
    this.schedulerRegistry.addInterval(
      RELOAD_INTERVAL_NAME,
      setInterval(
        () => this.backgroundWork.run(this.reload()),
        this.config.get('SNAPSHOT_RELOAD_INTERVAL_MS', { infer: true }),
      ),
    );
  }

  onApplicationShutdown(): void {
    clearTimeout(this.retryTimer);
    this.reloadedSnapshots.complete();
  }

  async changed(): Promise<void> {
    const isReloaded = await this.reload();
    if (!isReloaded) {
      this.retryReloadWithBackoff(FIRST_RETRY_DELAY_MS);
    }
    try {
      await this.publisher.publish(SNAPSHOT_CHANGED_CHANNEL, this.instanceId);
    } catch (error) {
      this.logger.warn(`Other instances were not told about a change: ${String(error)}`);
    }
  }

  private retryReloadWithBackoff(delayMs: number): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.backgroundWork.run(
        this.reload().then((isReloaded) => {
          if (!isReloaded) {
            this.retryReloadWithBackoff(Math.min(delayMs * 2, MAX_RETRY_DELAY_MS));
          }
        }),
      );
    }, delayMs);
  }

  private reload(): Promise<boolean> {
    const reloaded = this.lastReload.then(async () => {
      try {
        this.snapshot = await loadSnapshot(this.db, await this.readSettings());
        publishPrivateUpstreamsAllowed(this.snapshot.allowsPrivateUpstreams);
        this.reloadedSnapshots.next(this.snapshot);
        return true;
      } catch (error) {
        this.logger.error(`Snapshot reload failed; keeping the previous one: ${String(error)}`);
        return false;
      }
    });
    this.lastReload = reloaded;
    return reloaded;
  }

  private async readSettings(): Promise<SnapshotSettings> {
    const [
      termsRiskProviders,
      privateUpstreams,
      gatewayUserAgent,
      promptCapture,
      affinityIdleTime,
      affinityGrace,
      responseCacheTtl,
      concurrencyWait,
    ] = await Promise.all([
      this.queryBus.execute(new ShowTermsRiskProvidersQuery()),
      this.queryBus.execute(new ShowPrivateUpstreamsQuery()),
      this.queryBus.execute(new ShowGatewayUserAgentQuery()),
      this.queryBus.execute(new ShowPromptCaptureQuery()),
      this.queryBus.execute(new ShowAffinityIdleTimeQuery()),
      this.queryBus.execute(new ShowAffinityGraceQuery()),
      this.queryBus.execute(new ShowResponseCacheTtlQuery()),
      this.queryBus.execute(new ShowConcurrencyWaitQuery()),
    ]);
    return {
      allowsTermsRiskProviders: termsRiskProviders.allowed,
      allowsPrivateUpstreams: privateUpstreams.allowed,
      identifiesGatewayUpstream: gatewayUserAgent.identifiesGateway,
      capturesPrompts: promptCapture.capture,
      affinityIdleMinutes: affinityIdleTime.minutes,
      affinityGraceSeconds: affinityGrace.seconds,
      responseCacheTtlSeconds: responseCacheTtl.seconds,
      concurrencyWaitSeconds: concurrencyWait.seconds,
    };
  }
}

function firstConnectionAttemptOf(connection: Redis): Promise<void> {
  return new Promise((resolve) => {
    const settle = (): void => {
      connection.off('ready', settle);
      connection.off('error', settle);
      resolve();
    };
    connection.on('ready', settle);
    connection.on('error', settle);
  });
}
