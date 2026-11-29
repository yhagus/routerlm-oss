import { Query } from '@nestjs/cqrs';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';

export class ShowAffinityGraceQuery extends Query<AffinityGraceSetting> {}
