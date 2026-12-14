import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, gte, isNull, ne, or, sql } from 'drizzle-orm';
import type { Env } from '@/config/schemas/env.schema';
import { providerAccounts, providers, usageLogs } from '@/db/schemas';
import type { Database } from '@/db/schemas/relations';
import { RunInferenceCommand } from '@/inference/commands/impl/run-inference.command';
import { SlotWaitAbandonedError } from '@/inference/models/concurrency-slot';
import { openAiChatClientConverter } from '@/inference/protocols/openai-chat/openai-chat-client-converter';
import { ReadProviderAccountQuotaCommand } from '@/quota-meters/commands/impl/read-provider-account-quota.command';
import { WarmUpCommand } from '@/quota-meters/commands/impl/warm-up.command';
import {
  checkCycle,
  MAX_SENDS,
  MINUTE_MS,
  scheduledNow,
  supportsWarmUp,
  warmUpModel,
  WEEKLY_ONLY_MODEL,
} from '@/quota-meters/models/warm-up';
import type { WarmUp, WarmUpState } from '@/quota-meters/schemas/warm-up.schema';
import type { SnapshotUpstreamModel } from '@/snapshot/models/snapshot';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { planOf } from '@/upstream/models/plan-choice';
import { CooldownStore } from '@/upstream/providers/cooldown-store';
import type { UsageJob } from '@/usage/models/usage-job';
import { usageMeasurementsOf } from '@/usage/models/usage-measurements';

const RETRY_DELAYS = [MINUTE_MS, 5 * MINUTE_MS];
const FAILED_STATUS = 400;
const SERVER_ERROR = 500;
const MAX_OUTPUT_TOKENS = 16;
const accountColumns = {
  id: providerAccounts.id,
  userId: providerAccounts.userId,
  providerId: providerAccounts.providerId,
  plan: providerAccounts.plan,
  planChoice: providerAccounts.planChoice,
  enabled: providerAccounts.isEnabled,
  reader: providers.quotaReader,
  providerEnabled: providers.isEnabled,
  config: providerAccounts.warmUp,
  state: providerAccounts.warmUpState,
  reset: providerAccounts.warmUpResetAt,
};

function result(state: WarmUpState, status: WarmUpState['status'], reason: string): WarmUpState {
  return { ...state, checkedAt: Date.now(), status, reason };
}

function outcome(state: WarmUpState, job: UsageJob): WarmUpState {
  const { cost, isIncomplete } = usageMeasurementsOf(job.servedBy, job.usage);
  const attempt = job.attempts.at(-1);
  const status = attempt?.upstreamStatus ?? job.httpStatus;
  const success = job.httpStatus < FAILED_STATUS && !job.isCancelled;
  delete state.retryAt;
  if (cost !== null && cost > 0) {
    state.closed = true;
    state.lastSuccessAt = Date.now();
    return result(state, 'success', 'Positive cost recorded');
  }
  if (success && (cost === null || isIncomplete)) {
    state.closed = true;
    return result(state, 'failed', 'Cost unknown or usage incomplete');
  }
  const retry =
    success ||
    (attempt?.upstreamStatus ?? 0) >= SERVER_ERROR ||
    attempt?.failureReason === 'timeout' ||
    attempt?.failureReason === 'server_error';
  const count = state.attempts ?? 0;
  if (retry && count < MAX_SENDS) state.retryAt = Date.now() + RETRY_DELAYS[count - 1];
  else state.closed = true;
  const reason = success
    ? 'Zero cost'
    : (attempt?.failureReason ?? 'Request failed') + ' (HTTP ' + status + ')';
  return result(state, 'failed', count >= MAX_SENDS ? 'Retry limit reached: ' + reason : reason);
}

@CommandHandler(WarmUpCommand)
export class WarmUpHandler implements ICommandHandler<WarmUpCommand> {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly commands: CommandBus,
    private readonly snapshot: SnapshotService,
    private readonly cooldowns: CooldownStore,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async execute(command: WarmUpCommand): Promise<WarmUpState | null> {
    const { accountId, trigger, triggeredAt } = command;
    const account = await this.accountFor(accountId);
    if (!account?.config) return null;
    const { state, config } = account;
    const now = Date.now();
    if ((state.claimUntil ?? 0) > now) return null;
    if (trigger === 'scheduled' && !scheduledNow(config, state, triggeredAt)) return null;
    if (trigger === 'recovery' && config.mode !== 'recovery') return null;
    if (trigger === 'retry' && (!state.retryAt || state.retryAt > now)) return null;
    const claim = randomUUID();
    const timeout = this.config.get('PROBE_TIMEOUT_MS', { infer: true });
    const lease = timeout + this.config.get('QUOTA_READER_TIMEOUT_MS', { infer: true }) + MINUTE_MS;
    const [claimed] = await this.db
      .update(providerAccounts)
      .set({ warmUpState: { ...state, claim, claimUntil: now + lease } })
      .where(
        and(
          eq(providerAccounts.id, accountId),
          eq(providerAccounts.warmUp, config),
          eq(providerAccounts.warmUpState, state),
        ),
      )
      .returning({ id: providerAccounts.id });
    if (!claimed) return null;
    const ownsClaim = and(
      eq(providerAccounts.id, accountId),
      sql`${providerAccounts.warmUpState}->>'claim' = ${claim}`,
    );
    delete state.claim;
    delete state.claimUntil;
    if (state.retryAt && state.retryAt <= now) delete state.retryAt;
    if (trigger === 'scheduled') state.lastScheduledMinute = Math.floor(triggeredAt / MINUTE_MS);
    let finalState: WarmUpState | undefined;
    try {
      finalState = await this.evaluate(command, account, config, timeout, claim, lease);
      return finalState;
    } finally {
      await this.db
        .update(providerAccounts)
        .set({ warmUpState: finalState ?? result(state, 'failed', 'Evaluation interrupted') })
        .where(ownsClaim);
    }
  }

  private async evaluate(
    command: WarmUpCommand,
    account: Awaited<ReturnType<WarmUpHandler['accountFor']>>,
    config: WarmUp,
    timeout: number,
    claim: string,
    lease: number,
  ): Promise<WarmUpState> {
    const { id, userId, state, reader } = account;
    const skip = (reason: string) => result(state, 'skipped', reason);
    if (!account.enabled || !account.providerEnabled || !supportsWarmUp(reader))
      return skip('Account or Provider unavailable');
    const cooldownBeforeRead = await this.cooldowns.cooldowns([id]);
    if (cooldownBeforeRead.has(id) && !command.quota)
      return skip('Account cooling down or exhausted');
    const model = warmUpModel(
      this.snapshot.current,
      { ...account, plan: planOf(account) },
      config.upstreamModelId,
    );
    if (
      !model ||
      !model.provider.isUsable ||
      model.provider.isRefusedForTermsRisk ||
      !model.provider.providerAccounts.some((item) => item.id === id && item.isEnabled)
    )
      return skip('Model or Provider unavailable');
    const quota =
      command.quota ??
      (await this.commands.execute(new ReadProviderAccountQuotaCommand(id, 'warm-up')));
    const reason = checkCycle(state, quota, account.reset, Date.now());
    if (reason) {
      if (
        state.closed &&
        state.status &&
        reason === 'Cycle already complete' &&
        command.trigger === 'recovery'
      )
        return state;
      return skip(reason);
    }
    if ((await this.cooldowns.cooldowns([id])).has(id))
      return skip('Account cooling down or exhausted');
    const [used] = await this.db
      .select({ id: usageLogs.id })
      .from(usageLogs)
      .where(
        and(
          eq(usageLogs.providerAccountId, id),
          gte(usageLogs.createdAt, new Date(state.since ?? 0)),
          gt(usageLogs.cost, 0),
          reader === 'minimax-m-plan'
            ? or(
                isNull(usageLogs.upstreamModelName),
                ne(usageLogs.upstreamModelName, WEEKLY_ONLY_MODEL),
              )
            : undefined,
        ),
      )
      .limit(1);
    if (used) {
      state.closed = true;
      delete state.retryAt;
      return skip('Account already used');
    }
    const attempts = (state.attempts ?? 0) + 1;
    const [reserved] = await this.db
      .update(providerAccounts)
      .set({ warmUpState: { ...state, attempts, claim, claimUntil: Date.now() + lease } })
      .where(
        and(
          eq(providerAccounts.id, id),
          eq(providerAccounts.isEnabled, true),
          eq(providerAccounts.warmUp, config),
          sql`${providerAccounts.warmUpState}->>'claim' = ${claim}`,
        ),
      )
      .returning({ id: providerAccounts.id });
    if (!reserved) return skip('Configuration changed');
    state.attempts = attempts;
    const job = await this.send(model, id, userId, timeout);
    if (!job) {
      state.attempts = attempts - 1;
      return skip('Account busy or idle status unknown');
    }
    return outcome(state, job);
  }

  private async accountFor(id: string) {
    const [row] = await this.db
      .select(accountColumns)
      .from(providerAccounts)
      .innerJoin(providers, eq(providerAccounts.providerId, providers.id))
      .where(eq(providerAccounts.id, id));
    return row;
  }

  private async send(
    model: SnapshotUpstreamModel,
    id: string,
    userId: string,
    totalTimeoutMs: number,
  ): Promise<UsageJob | undefined> {
    let job: UsageJob | undefined;
    const body = {
      model: model.upstreamModelId,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: false,
      ...(model.capabilities.includes('reasoning') &&
      (!model.reasoning || model.reasoning.efforts.includes('low'))
        ? { reasoning_effort: 'low' }
        : {}),
    };
    try {
      await this.commands.execute(
        new RunInferenceCommand(
          openAiChatClientConverter,
          body,
          { kind: 'quota-warm-up', userId },
          {
            signal: new AbortController().signal,
            requestBytes: Buffer.byteLength(JSON.stringify(body)),
            requestHeaders: {},
            sender: { userAgent: null, clientIp: null },
          },
          (record) => {
            job = record;
          },
          { kind: 'probe', providerAccountId: id, upstreamModelId: model.id, totalTimeoutMs },
        ),
      );
    } catch (error) {
      if (error instanceof SlotWaitAbandonedError) return undefined;
      if (!job) throw error;
    }
    return job;
  }
}
