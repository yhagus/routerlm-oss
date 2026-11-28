import { Query } from '@nestjs/cqrs';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';

export class ShowAffinityIdleTimeQuery extends Query<AffinityIdleTimeSetting> {}
