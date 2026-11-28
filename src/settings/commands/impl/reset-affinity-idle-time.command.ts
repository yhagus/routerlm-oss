import { Command } from '@nestjs/cqrs';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';

export class ResetAffinityIdleTimeCommand extends Command<AffinityIdleTimeSetting> {}
