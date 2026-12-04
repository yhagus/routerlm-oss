import { Injectable } from '@nestjs/common';
import type { QuotaReaderName } from '@/db/schemas';
import type { QuotaReader } from '@/quota-meters/models/quota-reader';
import type { UsageResetPort } from '@/quota-meters/models/usage-reset';
import { FreePiQuotaReader } from './freepi-quota-reader';
import { KimiCodeQuotaReader } from './kimi-code-quota-reader';
import { MiniMaxMPlanQuotaReader } from './minimax-m-plan-quota-reader';
import { OpenAiCodexQuotaReader } from './openai-codex-quota-reader';
import { WorkBuddyQuotaReader } from './workbuddy-quota-reader';

@Injectable()
export class QuotaReaders {
  private readonly readers: Record<QuotaReaderName, QuotaReader>;

  constructor(
    miniMaxMPlan: MiniMaxMPlanQuotaReader,
    kimiCode: KimiCodeQuotaReader,
    openAiCodex: OpenAiCodexQuotaReader,
    workBuddy: WorkBuddyQuotaReader,
    freePi: FreePiQuotaReader,
  ) {
    this.readers = {
      'minimax-m-plan': miniMaxMPlan,
      'kimi-code': kimiCode,
      'openai-codex': openAiCodex,
      workbuddy: workBuddy,
      freepi: freePi,
    };
  }

  readerFor(name: QuotaReaderName): QuotaReader {
    return this.readers[name];
  }

  usageResetsOf(name: QuotaReaderName | null): UsageResetPort | undefined {
    return name === null ? undefined : this.readerFor(name).usageResets;
  }
}
