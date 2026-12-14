import { Command } from '@nestjs/cqrs';
import type { WarmUpState, ConfigureWarmUp } from '@/quota-meters/schemas/warm-up.schema';
import type { ProviderAccountQuota } from '@/quota-meters/models/quota-meter';

export class ConfigureWarmUpCommand extends Command<void> {
  constructor(
    readonly ownerId: string,
    readonly config: ConfigureWarmUp,
  ) {
    super();
  }
}
export class WarmUpCommand extends Command<WarmUpState | null> {
  constructor(
    readonly accountId: string,
    readonly trigger: 'manual' | 'scheduled' | 'recovery' | 'retry',
    readonly quota?: ProviderAccountQuota,
    readonly triggeredAt = Date.now(),
  ) {
    super();
  }
}
