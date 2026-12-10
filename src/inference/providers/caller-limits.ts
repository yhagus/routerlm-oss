import { Injectable } from '@nestjs/common';
import { InjectThrottlerStorage, minutes, type ThrottlerStorage } from '@nestjs/throttler';
import {
  allowancesForModel,
  type ApiKeyPrincipal,
  type ModelAllowanceLimits,
} from '@/api-keys/models/api-key';
import type { GroupedModel } from '@/libs/models/allowed-models';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';
import {
  apiKeySlotHolder,
  type HeldSlot,
  modelAllowanceSlotHolder,
  type SlotHolder,
  type SlotWait,
  UNCOUNTED_SLOT,
} from '@/inference/models/concurrency-slot';
import { GatewayError } from '@/inference/models/gateway-error';
import type { InferenceCaller } from '@/inference/models/inference';
import type { UsageMeter } from '@/inference/models/usage-meter';
import { ConcurrencySlots } from './concurrency-slots';

const REQUEST_RATE_THROTTLER = 'request-rate';
const REQUEST_RATE_WINDOW = minutes(1);
const NO_BLOCK = 0;

@Injectable()
export class CallerLimits {
  constructor(
    private readonly spendLimitFlags: SpendLimitFlags,
    @InjectThrottlerStorage() private readonly throttlerStorage: ThrottlerStorage,
    private readonly slots: ConcurrencySlots,
    private readonly snapshot: SnapshotService,
  ) {}

  async waitForSlots(
    caller: InferenceCaller,
    allowance: ModelAllowanceLimits | null,
    wait: SlotWait,
  ): Promise<HeldSlot[]> {
    if (caller.kind !== 'api-key') {
      return [];
    }
    const held: HeldSlot[] = [];
    try {
      if (allowance !== null) {
        held.push(await this.waitForHolder(this.allowanceHolderOf(allowance), wait));
      }
      held.push(await this.waitForHolder(this.apiKeyHolderOf(caller.principal), wait));
      return held;
    } catch (error) {
      for (const slot of held) {
        slot.release();
      }
      throw error;
    }
  }

  async assertWithinCapSpendLimit(caller: InferenceCaller): Promise<void> {
    if (caller.kind !== 'api-key' || caller.principal.spendLimitMode !== 'cap') {
      return;
    }
    await this.assertWithinSpendLimit(caller);
  }

  async admitForResolvedModel(
    caller: InferenceCaller,
    model: GroupedModel | null,
    meter: UsageMeter,
  ): Promise<ModelAllowanceLimits | null> {
    if (caller.kind !== 'api-key') {
      return null;
    }
    const matching = model !== null ? allowancesForModel(caller.principal, model) : [];
    const selected = await this.firstWithSpendRoom(matching);
    if (selected !== null) {
      meter.modelAllowanceResolved({ id: selected.id, label: selected.label });
      await this.assertWithinModelAllowanceRequestRate(selected);
      return selected;
    }
    if (caller.principal.spendLimitMode === 'fallback') {
      await this.assertWithinSpendLimit(caller);
      return null;
    }
    const lastTried = matching.at(-1);
    if (lastTried !== undefined) {
      meter.modelAllowanceResolved({ id: lastTried.id, label: lastTried.label });
      throw new GatewayError(
        'model_allowance_spend_limit_reached',
        'This Model Allowance has reached its Spend Limit',
        'client',
        lastTried.id,
      );
    }
    return null;
  }

  async assertWithinSpendLimit(caller: InferenceCaller): Promise<void> {
    if (caller.kind !== 'api-key') {
      return;
    }
    const { apiKeyId, spendLimit } = caller.principal;
    if (spendLimit !== null && (await this.spendLimitFlags.isReached(apiKeyId))) {
      throw new GatewayError(
        'spend_limit_reached',
        'This API Key has reached its Spend Limit',
        'client',
      );
    }
  }

  async assertWithinRequestRate(caller: InferenceCaller): Promise<void> {
    if (caller.kind !== 'api-key') {
      return;
    }
    if (await this.isPastRequestRate(caller.principal)) {
      throw new GatewayError(
        'request_rate_exceeded',
        'This API Key has sent more requests this minute than its Request Rate allows',
        'client',
      );
    }
  }

  async assertWithinModelAllowanceRequestRate(allowance: ModelAllowanceLimits): Promise<void> {
    if (allowance.requestRate === null) {
      return;
    }
    if (await this.isPastAllowanceRequestRate(allowance)) {
      throw new GatewayError(
        'model_allowance_request_rate_exceeded',
        'This Model Allowance has taken more requests this minute than its Request Rate allows',
        'client',
        allowance.id,
      );
    }
  }

  private async firstWithSpendRoom(
    allowances: ModelAllowanceLimits[],
  ): Promise<ModelAllowanceLimits | null> {
    for (const allowance of allowances) {
      if (await this.hasAllowanceSpendRoom(allowance)) {
        return allowance;
      }
    }
    return null;
  }

  private async hasAllowanceSpendRoom(allowance: ModelAllowanceLimits): Promise<boolean> {
    if (allowance.spendLimit === null) {
      return true;
    }
    return !(await this.spendLimitFlags.isAllowanceReached(allowance.id));
  }

  private waitForHolder(holder: SlotHolder, wait: SlotWait): Promise<HeldSlot> {
    if (holder.currentLimit() === null) {
      return Promise.resolve(UNCOUNTED_SLOT);
    }
    return this.slots.takeFirstFree([holder], wait).then(({ slot }) => slot);
  }

  private apiKeyHolderOf(principal: ApiKeyPrincipal): SlotHolder {
    return apiKeySlotHolder(principal, () => this.snapshot.current);
  }

  private allowanceHolderOf(allowance: ModelAllowanceLimits): SlotHolder {
    return modelAllowanceSlotHolder(allowance, () => this.snapshot.current);
  }

  private async isPastRequestRate({ apiKeyId, requestRate }: ApiKeyPrincipal): Promise<boolean> {
    if (requestRate === null) {
      return false;
    }
    return this.incrementRequestRate(`${apiKeyId}:${requestRate}`, requestRate);
  }

  private isPastAllowanceRequestRate({ id, requestRate }: ModelAllowanceLimits): Promise<boolean> {
    if (requestRate === null) {
      return Promise.resolve(false);
    }
    return this.incrementRequestRate(`${id}:${requestRate}`, requestRate);
  }

  private async incrementRequestRate(rateKey: string, requestRate: number): Promise<boolean> {
    const { isBlocked } = await this.throttlerStorage.increment(
      rateKey,
      REQUEST_RATE_WINDOW,
      requestRate,
      NO_BLOCK,
      REQUEST_RATE_THROTTLER,
    );
    return isBlocked;
  }
}
