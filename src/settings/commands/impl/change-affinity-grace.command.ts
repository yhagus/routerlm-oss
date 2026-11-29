import { Command } from '@nestjs/cqrs';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';

export class ChangeAffinityGraceCommand extends Command<AffinityGraceSetting> {
  constructor(readonly seconds: number) {
    super();
  }
}
