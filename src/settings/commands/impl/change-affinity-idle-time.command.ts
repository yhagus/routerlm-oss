import { Command } from '@nestjs/cqrs';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';

export class ChangeAffinityIdleTimeCommand extends Command<AffinityIdleTimeSetting> {
  constructor(readonly minutes: number) {
    super();
  }
}
