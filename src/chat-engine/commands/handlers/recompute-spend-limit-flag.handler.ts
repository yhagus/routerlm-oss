import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { RecomputeSpendLimitFlagCommand } from '@/chat-engine/commands/impl/recompute-spend-limit-flag.command';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';

@CommandHandler(RecomputeSpendLimitFlagCommand)
export class RecomputeSpendLimitFlagHandler implements ICommandHandler<RecomputeSpendLimitFlagCommand> {
  constructor(private readonly spendLimitFlags: SpendLimitFlags) {}

  execute({ apiKeyId }: RecomputeSpendLimitFlagCommand): Promise<boolean> {
    return this.spendLimitFlags.recompute(apiKeyId);
  }
}
