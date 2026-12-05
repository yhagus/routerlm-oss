import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { RecomputeModelAllowanceSpendLimitFlagCommand } from '@/chat-engine/commands/impl/recompute-model-allowance-spend-limit-flag.command';
import { SpendLimitFlags } from '@/spend-limits/providers/spend-limit-flags';

@CommandHandler(RecomputeModelAllowanceSpendLimitFlagCommand)
export class RecomputeModelAllowanceSpendLimitFlagHandler implements ICommandHandler<RecomputeModelAllowanceSpendLimitFlagCommand> {
  constructor(private readonly spendLimitFlags: SpendLimitFlags) {}

  execute({ modelAllowanceId }: RecomputeModelAllowanceSpendLimitFlagCommand): Promise<boolean> {
    return this.spendLimitFlags.recomputeAllowance(modelAllowanceId);
  }
}
