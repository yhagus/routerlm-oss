import { Command } from '@nestjs/cqrs';

export class RecomputeSpendLimitFlagCommand extends Command<boolean> {
  constructor(readonly apiKeyId: string) {
    super();
  }
}
