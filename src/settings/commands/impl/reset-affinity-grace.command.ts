import { Command } from '@nestjs/cqrs';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';

export class ResetAffinityGraceCommand extends Command<AffinityGraceSetting> {}
