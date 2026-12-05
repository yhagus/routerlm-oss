import { Command } from '@nestjs/cqrs';

export class RecomputeModelAllowanceSpendLimitFlagCommand extends Command<boolean> {
  constructor(readonly modelAllowanceId: string) {
    super();
  }
}
