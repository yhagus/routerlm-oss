import { scheduledNow } from '@/quota-meters/models/warm-up';
import { WarmUpCommand } from '@/quota-meters/commands/impl/warm-up.command';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Job, Queue } from 'bullmq';
import { and, eq, exists, isNotNull, isNull, lt, lte, or } from 'drizzle-orm';
import type { Database } from '@/db/schemas/relations';
import { providerAccounts, providers, quotaMeters } from '@/db/schemas';
import { BackgroundWork } from '@/libs/providers/background-work';
import { QUOTA_METERS_QUEUE } from '@/queue/models/queue-names';
import { ReadProviderAccountQuotaCommand } from '@/quota-meters/commands/impl/read-provider-account-quota.command';

export const QUOTA_READING_SCHEDULER = 'quota-reading';
const READ_DUE_ACCOUNTS_JOB = 'read-due-accounts';

const MINUTE_MS = 60 * 1000;
const TICK_EVERY_MS = MINUTE_MS;
const READ_EVERY_MS = 5 * MINUTE_MS;
const READ_LOW_EVERY_MS = MINUTE_MS;
const LOW_REMAINING_PERCENT = 10;
const TICK_TOLERANCE_MS = TICK_EVERY_MS / 2;

@Injectable()
export class QuotaReadingSchedule implements OnApplicationBootstrap {
  private readonly logger = new Logger(QuotaReadingSchedule.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(QUOTA_METERS_QUEUE) private readonly queue: Queue,
    private readonly commandBus: CommandBus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const recovering = await this.db
      .select({ id: providerAccounts.id })
      .from(providerAccounts)
      .where(and(isNotNull(providerAccounts.warmUp), eq(providerAccounts.isEnabled, true)));
    await Promise.allSettled(
      recovering.map(({ id }) => this.commandBus.execute(new WarmUpCommand(id, 'recovery'))),
    );
    await this.queue.upsertJobScheduler(
      QUOTA_READING_SCHEDULER,
      { every: TICK_EVERY_MS },
      { name: READ_DUE_ACCOUNTS_JOB, opts: { removeOnComplete: true, removeOnFail: true } },
    );
  }

  async readDueProviderAccounts(): Promise<void> {
    const now = Date.now();
    const due = new Set(await this.dueProviderAccountIds(new Date(now)));
    const configured = await this.db
      .select({
        id: providerAccounts.id,
        config: providerAccounts.warmUp,
        state: providerAccounts.warmUpState,
      })
      .from(providerAccounts)
      .where(and(isNotNull(providerAccounts.warmUp), eq(providerAccounts.isEnabled, true)));
    const triggers = new Map<string, WarmUpCommand['trigger']>();
    for (const { id, config, state } of configured) {
      if (!config) continue;
      if (scheduledNow(config, state, now)) triggers.set(id, 'scheduled');
      else if (state.retryAt && state.retryAt <= now) triggers.set(id, 'retry');
      else if (
        config.mode === 'recovery' &&
        (due.has(id) || !state.checkedAt || (state.resetAt && state.resetAt <= now))
      )
        triggers.set(id, 'recovery');
    }
    const dueAccountIds = [...new Set([...due, ...triggers.keys()])];
    const readings = await Promise.allSettled(
      dueAccountIds.map(async (id) => {
        const trigger = triggers.get(id);
        const quota = due.has(id)
          ? await this.commandBus.execute(new ReadProviderAccountQuotaCommand(id))
          : undefined;
        if (trigger) await this.commandBus.execute(new WarmUpCommand(id, trigger, quota, now));
      }),
    );
    for (const reading of readings) {
      if (reading.status === 'rejected') {
        this.logger.error(`A scheduled quota reading failed: ${String(reading.reason)}`);
      }
    }
  }

  private async dueProviderAccountIds(now: Date): Promise<string[]> {
    const relaxedCutoff = new Date(now.getTime() - READ_EVERY_MS + TICK_TOLERANCE_MS);
    const lowCutoff = new Date(now.getTime() - READ_LOW_EVERY_MS + TICK_TOLERANCE_MS);
    const hasLowUnscopedMeter = exists(
      this.db
        .select({ id: quotaMeters.id })
        .from(quotaMeters)
        .where(
          and(
            eq(quotaMeters.providerAccountId, providerAccounts.id),
            isNull(quotaMeters.scope),
            lt(quotaMeters.remainingPercent, LOW_REMAINING_PERCENT),
          ),
        ),
    );
    const due = await this.db
      .select({ id: providerAccounts.id })
      .from(providerAccounts)
      .innerJoin(providers, eq(providers.id, providerAccounts.providerId))
      .where(
        and(
          eq(providerAccounts.isEnabled, true),
          isNotNull(providers.quotaReader),
          or(
            isNull(providerAccounts.quotaCheckedAt),
            lte(providerAccounts.quotaCheckedAt, relaxedCutoff),
            and(lte(providerAccounts.quotaCheckedAt, lowCutoff), hasLowUnscopedMeter),
          ),
        ),
      );
    return due.map((account) => account.id);
  }
}

@Processor(QUOTA_METERS_QUEUE)
export class QuotaReadingScheduleProcessor extends WorkerHost {
  constructor(
    private readonly schedule: QuotaReadingSchedule,
    private readonly backgroundWork: BackgroundWork,
  ) {
    super();
  }

  async process(_job: Job): Promise<void> {
    await this.backgroundWork.track(this.schedule.readDueProviderAccounts());
  }
}
