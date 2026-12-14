import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ReadProviderAccountQuotaCommand } from '@/quota-meters/commands/impl/read-provider-account-quota.command';
import type { UpstreamProtocol } from '@/db/schemas';
import { BackgroundWork } from '@/libs/providers/background-work';
import type { SnapshotProviderAccount } from '@/snapshot/models/snapshot';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { MarkProviderAccountExhaustedCommand } from '@/upstream/commands/impl/mark-provider-account-exhausted.command';
import { DISABLING_REFUSAL_COUNT, disabledReasonOf } from '@/upstream/models/disabled-reason';
import {
  apiKeyCredential,
  CredentialUnavailableError,
  OauthLoginRefusedError,
  type ProviderAccountCredential,
} from '@/upstream/models/provider-account-credential';
import { CooldownStore } from '@/upstream/providers/cooldown-store';
import {
  type CredentialReadOptions,
  ProviderAccountCredentials,
} from '@/upstream/providers/provider-account-credentials';
import { ProviderAccountHealth } from '@/upstream/providers/provider-account-health';
import { ProviderKeyCipher } from '@/upstream/providers/provider-key-cipher';
import {
  AttemptFailedError,
  exhaustionError,
  gatewayErrorFor,
} from '@/inference/models/attempt-failure';
import {
  SlotWaitAbandonedError,
  type HeldSlot,
  providerAccountSlotHolder,
  type SlotHolder,
  type SlotWait,
} from '@/inference/models/concurrency-slot';
import {
  accountsInAffinityOrder,
  affinityAfterAnswer,
  affinityBindingOf,
  affinityOwnerOf,
  hasSharedTopTier,
  type PathAffinity,
  pathAffinityOf,
} from '@/inference/models/affinity';
import type { PromptCacheKeyOwner } from '@/inference/models/prompt-cache-key';
import { exhaustedUntilOf } from '@/inference/models/quota-exhausted-error';
import {
  type AttemptPath,
  type AttemptTarget,
  attemptTargets,
  servingProviderAccounts,
} from '@/inference/models/route-selection';
import type { Destination } from '@/inference/models/destination';
import type { SentServiceTier } from '@/inference/models/service-tier';
import type { UsageMeter } from '@/inference/models/usage-meter';
import { AffinityStore } from './affinity-store';
import { ConcurrencySlots } from './concurrency-slots';

export const MAX_ATTEMPTS_PER_REQUEST = 5;

const MS_PER_SECOND = 1000;

const DISABLES_REFUSED_LOGIN: CredentialReadOptions = { disablesRefusedLogin: true };
const LEAVES_REFUSED_LOGIN_ENABLED: CredentialReadOptions = { disablesRefusedLogin: false };

export interface PreparedAttempt<Answer> {
  upstreamProtocol: UpstreamProtocol;
  sentServiceTier: SentServiceTier | null;
  send(credential: ProviderAccountCredential, slot: HeldSlot): Promise<Answer>;
}

interface FallbackProgress {
  failures: AttemptFailedError[];
  skippedAccountIds: Set<string>;
  attemptedAccountIds: Set<string>;
}

@Injectable()
export class AttemptRunner {
  private readonly logger = new Logger(AttemptRunner.name);

  constructor(
    private readonly cipher: ProviderKeyCipher,
    private readonly credentials: ProviderAccountCredentials,
    private readonly cooldowns: CooldownStore,
    private readonly providerAccountHealth: ProviderAccountHealth,
    private readonly commandBus: CommandBus,
    private readonly backgroundWork: BackgroundWork,
    private readonly slots: ConcurrencySlots,
    private readonly snapshot: SnapshotService,
    private readonly affinities: AffinityStore,
  ) {}

  answer<Answer>(
    destination: Destination,
    owner: PromptCacheKeyOwner,
    conversationFingerprint: string | null,
    meter: UsageMeter,
    wait: SlotWait,
    prepare: (target: AttemptTarget) => PreparedAttempt<Answer>,
  ): Promise<Answer> {
    if (destination.kind === 'probe') {
      return this.probeAnswer(
        destination.target,
        meter,
        wait,
        prepare,
        owner.kind === 'quota-warm-up',
      );
    }
    return this.firstAnswer(
      destination.paths,
      owner,
      conversationFingerprint,
      meter,
      wait,
      prepare,
    );
  }

  async firstAnswer<Answer>(
    paths: AttemptPath[],
    owner: PromptCacheKeyOwner,
    conversationFingerprint: string | null,
    meter: UsageMeter,
    wait: SlotWait,
    prepare: (target: AttemptTarget) => PreparedAttempt<Answer>,
  ): Promise<Answer> {
    const servingAccountIds = servingProviderAccountIdsOf(paths);
    const [cooldowns, affinities] = await Promise.all([
      this.cooldowns.recentCooldowns(servingAccountIds),
      this.pathAffinitiesOf(paths, owner, conversationFingerprint),
    ]);
    const progress: FallbackProgress = {
      failures: [],
      skippedAccountIds: new Set(cooldowns.keys()),
      attemptedAccountIds: new Set(),
    };
    const recordedExhaustedAccountIds = new Set<string>();
    const accountsInOrder = (path: AttemptPath): SnapshotProviderAccount[] =>
      accountsInAffinityOrder(path, affinities.get(path.upstreamModel.id) ?? null);
    const targets = attemptTargets(paths, accountsInOrder, (target) => {
      const accountId = target.providerAccount.id;
      if (!progress.skippedAccountIds.has(accountId)) {
        return false;
      }
      if (
        cooldowns.get(accountId)?.cause === 'exhausted' &&
        !recordedExhaustedAccountIds.has(accountId)
      ) {
        recordedExhaustedAccountIds.add(accountId);
        meter.attemptSkippedAsExhausted(target);
      }
      return true;
    });
    const fullTargets: AttemptTarget[] = [];
    const fullAccountIds = new Set<string>();
    for (const target of targets) {
      if (progress.failures.length === MAX_ATTEMPTS_PER_REQUEST) {
        break;
      }
      const slot = fullAccountIds.has(target.providerAccount.id)
        ? null
        : await this.slotWithinAffinityGrace(target, affinities, wait);
      if (!slot) {
        fullAccountIds.add(target.providerAccount.id);
        fullTargets.push(target);
        continue;
      }
      const answered = await this.fallbackAttempt(target, slot, prepare, meter, progress);
      if (answered) {
        this.recordAffinity(affinities, target, fullAccountIds, progress, meter);
        return answered.answer;
      }
    }
    while (progress.failures.length < MAX_ATTEMPTS_PER_REQUEST) {
      const waitingTargets = fullTargets.filter(
        (target) => !progress.skippedAccountIds.has(target.providerAccount.id),
      );
      if (waitingTargets.length === 0) {
        break;
      }
      const holders = distinctSlotHolders(
        waitingTargets.map((target) => this.slotHolderOf(target)),
      );
      const { holder, slot } = await this.slots.takeFirstFree(holders, wait);
      const targetIndex = fullTargets.findIndex(
        (target) => target.providerAccount.id === holder.id,
      );
      const [target] = fullTargets.splice(targetIndex, 1);
      const answered = await this.fallbackAttempt(target, slot, prepare, meter, progress);
      if (answered) {
        this.recordAffinity(affinities, target, fullAccountIds, progress, meter);
        return answered.answer;
      }
    }
    throw exhaustionError(
      progress.failures,
      servingAccountIds.map((id) => cooldowns.get(id)?.cause ?? null),
    );
  }

  private async slotWithinAffinityGrace(
    target: AttemptTarget,
    affinities: Map<string, PathAffinity>,
    wait: SlotWait,
  ): Promise<HeldSlot | null> {
    const holder = this.slotHolderOf(target);
    const slot = await this.slots.takeIfFree(holder, wait);
    const isBoundAccount =
      affinities.get(target.upstreamModel.id)?.boundAccountId === target.providerAccount.id;
    const graceMs = this.snapshot.current.affinityGraceSeconds * MS_PER_SECOND;
    if (slot || !isBoundAccount || graceMs === 0) {
      return slot;
    }
    return this.slots.takeWithinGrace(holder, wait, graceMs);
  }

  private async pathAffinitiesOf(
    paths: AttemptPath[],
    owner: PromptCacheKeyOwner,
    conversationFingerprint: string | null,
  ): Promise<Map<string, PathAffinity>> {
    const affinityOwner = affinityOwnerOf(owner);
    const bindings = paths.map((path) => ({
      path,
      binding: affinityBindingOf(affinityOwner, path, conversationFingerprint),
    }));
    const movedAccountIds = await this.affinities.movedAccountIds(
      bindings.filter(({ path }) => hasSharedTopTier(path)).map(({ binding }) => binding),
    );
    const affinities = new Map<string, PathAffinity>();
    for (const { path, binding } of bindings) {
      const affinity = pathAffinityOf(binding, path, movedAccountIds.get(binding.key));
      if (affinity) {
        affinities.set(path.upstreamModel.id, affinity);
      }
    }
    return affinities;
  }

  private recordAffinity(
    affinities: Map<string, PathAffinity>,
    target: AttemptTarget,
    fullAccountIds: Set<string>,
    { attemptedAccountIds }: FallbackProgress,
    meter: UsageMeter,
  ): void {
    const affinity = affinities.get(target.upstreamModel.id);
    if (!affinity) {
      return;
    }
    const boundAccountId = affinity.boundAccountId;
    const isBoundAccountOnlyFull =
      fullAccountIds.has(boundAccountId) && !attemptedAccountIds.has(boundAccountId);
    const choice = affinityAfterAnswer(affinity, target.providerAccount.id, isBoundAccountOnlyFull);
    meter.whenFinished((job) => this.affinities.record(affinity.binding, choice, job.usage));
  }

  private async fallbackAttempt<Answer>(
    target: AttemptTarget,
    slot: HeldSlot,
    prepare: (target: AttemptTarget) => PreparedAttempt<Answer>,
    meter: UsageMeter,
    { failures, skippedAccountIds, attemptedAccountIds }: FallbackProgress,
  ): Promise<{ answer: Answer } | null> {
    attemptedAccountIds.add(target.providerAccount.id);
    try {
      const answer = await this.attemptWithCredential(
        target,
        prepare,
        slot,
        meter,
        DISABLES_REFUSED_LOGIN,
      );
      void this.cooldowns.resetRefusalsAfterSuccess(target.providerAccount.id);
      return { answer };
    } catch (error) {
      if (!(error instanceof AttemptFailedError)) {
        throw error;
      }
      meter.attemptFailed(error);
      failures.push(error);
      if (error.reason !== 'not_in_plan') {
        skippedAccountIds.add(target.providerAccount.id);
      }
      await this.afterFailedAttempt(error, target);
      if (error.reason === 'bad_request') {
        throw gatewayErrorFor(error);
      }
      return null;
    }
  }

  private async probeAnswer<Answer>(
    target: AttemptTarget,
    meter: UsageMeter,
    wait: SlotWait,
    prepare: (target: AttemptTarget) => PreparedAttempt<Answer>,
    onlyIfIdle: boolean,
  ): Promise<Answer> {
    const holder = this.slotHolderOf(target);
    const slot = onlyIfIdle
      ? await this.slots.takeOnlyIfIdle(holder, wait)
      : (await this.slots.takeFirstFree([holder], wait)).slot;
    if (!slot) throw new SlotWaitAbandonedError();
    try {
      return await this.attemptWithCredential(
        target,
        prepare,
        slot,
        meter,
        LEAVES_REFUSED_LOGIN_ENABLED,
        !onlyIfIdle,
      );
    } catch (error) {
      if (!(error instanceof AttemptFailedError)) {
        throw error;
      }
      meter.attemptFailed(error);
      throw gatewayErrorFor(error);
    }
  }

  private slotHolderOf(target: AttemptTarget): SlotHolder {
    return providerAccountSlotHolder(target, () => this.snapshot.current);
  }

  async afterFailedAttempt(
    failure: AttemptFailedError,
    { route, upstreamModel, providerAccount }: AttemptTarget,
  ): Promise<void> {
    const path = route ? `Route ${route.id}` : `Upstream Model ${upstreamModel.id} (direct)`;
    this.logger.warn(
      `Attempt failed (${failure.reason}, status ${failure.upstreamStatus ?? 'none'}) ` +
        `on ${path}, Provider Account ${providerAccount.id}: ${failure.message}`,
    );
    const lastError = `${failure.reason}: ${failure.message}`;
    switch (failure.reason) {
      case 'bad_request':
      case 'not_in_plan':
        return;
      case 'unauthorized':
        if (failure.upstreamStatus === HttpStatus.FORBIDDEN) {
          await this.afterForbiddenAttempt(failure, providerAccount.id, lastError);
          return;
        }
        this.backgroundWork.run(
          this.providerAccountHealth.disable(
            providerAccount.id,
            disabledReasonOf(
              providerAccount.credential.kind === 'oauth-login' ? 'sign-in-again' : 'refused-key',
              failure.upstreamStatus,
            ),
            lastError,
          ),
        );
        return;
      case 'rate_limited':
      case 'server_error':
      case 'timeout':
      case 'connection_error':
      case 'stream_interrupted':
        this.backgroundWork.run(
          this.providerAccountHealth.recordFailure(providerAccount.id, lastError),
        );
        await this.cooldowns.startCooldown(providerAccount.id, failure.reason, failure.retryAfter);
        return;
      case 'exhausted':
        this.backgroundWork.run(
          this.providerAccountHealth.recordFailure(providerAccount.id, lastError),
        );
        await this.commandBus.execute(
          new MarkProviderAccountExhaustedCommand(
            providerAccount.id,
            exhaustedUntilOf(failure.upstreamResponse?.body ?? ''),
          ),
        );
        this.backgroundWork.run(this.readQuota(providerAccount.id));
        return;
    }
  }

  private async attemptWithCredential<Answer>(
    target: AttemptTarget,
    prepare: (target: AttemptTarget) => PreparedAttempt<Answer>,
    slot: HeldSlot,
    meter: UsageMeter,
    credentialOptions: CredentialReadOptions,
    retryRejectedLogin = true,
  ): Promise<Answer> {
    try {
      return await this.attemptHoldingSlot(
        target,
        prepare(target),
        slot,
        meter,
        credentialOptions,
        retryRejectedLogin,
      );
    } catch (error) {
      slot.release();
      throw error;
    }
  }

  private async attemptHoldingSlot<Answer>(
    target: AttemptTarget,
    attempt: PreparedAttempt<Answer>,
    slot: HeldSlot,
    meter: UsageMeter,
    credentialOptions: CredentialReadOptions,
    retryRejectedLogin: boolean,
  ): Promise<Answer> {
    const account = target.providerAccount;
    meter.attemptStarted(
      target,
      attempt.upstreamProtocol,
      attempt.sentServiceTier,
      this.snapshot.current,
    );
    const credential = await this.credentialOf(account, credentialOptions);
    meter.credentialUsed(credential.secret);
    try {
      return await attempt.send(credential, slot);
    } catch (error) {
      if (!retryRejectedLogin || !isRejectedOauthLogin(error, account)) {
        throw error;
      }
      this.logger.warn(
        `The Provider answered 401 to the OAuth Login of Provider Account ${account.id}; ` +
          'refreshing it and trying once more',
      );
      meter.attemptFailed(error);
      meter.attemptStarted(
        target,
        attempt.upstreamProtocol,
        attempt.sentServiceTier,
        this.snapshot.current,
      );
      const renewed = await asAttemptFailure(() =>
        this.credentials.credentialAfterRejection(account.id, credential.secret, credentialOptions),
      );
      meter.credentialUsed(renewed.secret);
      return await attempt.send(renewed, slot);
    }
  }

  credentialOf(
    account: SnapshotProviderAccount,
    options: CredentialReadOptions = DISABLES_REFUSED_LOGIN,
  ): Promise<ProviderAccountCredential> {
    if (account.credential.kind === 'api-key') {
      return Promise.resolve(
        apiKeyCredential(this.cipher.decrypt(account.credential.encryptedKey)),
      );
    }
    return asAttemptFailure(() => this.credentials.credentialOf(account.id, options));
  }

  private async afterForbiddenAttempt(
    failure: AttemptFailedError,
    providerAccountId: string,
    lastError: string,
  ): Promise<void> {
    const refusalCount = await this.cooldowns.countRefusal(providerAccountId);
    if (refusalCount >= DISABLING_REFUSAL_COUNT) {
      await this.cooldowns.resetRefusals(providerAccountId);
      this.backgroundWork.run(
        this.providerAccountHealth.disable(
          providerAccountId,
          disabledReasonOf('repeated-refusals', failure.upstreamStatus),
          lastError,
        ),
      );
      return;
    }
    this.backgroundWork.run(this.providerAccountHealth.recordFailure(providerAccountId, lastError));
    await this.cooldowns.startCooldown(providerAccountId, failure.reason, failure.retryAfter);
  }

  private async readQuota(providerAccountId: string): Promise<void> {
    try {
      await this.commandBus.execute(new ReadProviderAccountQuotaCommand(providerAccountId));
    } catch (error) {
      this.logger.warn(
        `Quota of Exhausted Provider Account ${providerAccountId} not read: ${String(error)}`,
      );
    }
  }
}

function isRejectedOauthLogin(
  error: unknown,
  account: SnapshotProviderAccount,
): error is AttemptFailedError {
  return (
    account.credential.kind === 'oauth-login' &&
    error instanceof AttemptFailedError &&
    error.upstreamStatus === HttpStatus.UNAUTHORIZED
  );
}

async function asAttemptFailure(
  readCredential: () => Promise<ProviderAccountCredential>,
): Promise<ProviderAccountCredential> {
  try {
    return await readCredential();
  } catch (error) {
    if (error instanceof OauthLoginRefusedError) {
      throw new AttemptFailedError('unauthorized', null, error.message, null, { cause: error });
    }
    if (error instanceof CredentialUnavailableError) {
      throw new AttemptFailedError('connection_error', null, error.message, null, { cause: error });
    }
    throw error;
  }
}

function distinctSlotHolders(holders: SlotHolder[]): SlotHolder[] {
  const byId = new Map(holders.map((holder) => [holder.id, holder]));
  return [...byId.values()];
}

function servingProviderAccountIdsOf(paths: AttemptPath[]): string[] {
  return paths.flatMap((path) => servingProviderAccounts(path).map((account) => account.id));
}
