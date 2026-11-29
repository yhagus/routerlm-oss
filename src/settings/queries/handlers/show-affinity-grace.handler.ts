import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { toAffinityGraceSetting } from '@/settings/models/affinity-grace-view';
import type { AffinityGraceSetting } from '@/settings/models/affinity-grace';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ShowAffinityGraceQuery } from '@/settings/queries/impl/show-affinity-grace.query';

@QueryHandler(ShowAffinityGraceQuery)
export class ShowAffinityGraceHandler implements IQueryHandler<ShowAffinityGraceQuery> {
  constructor(private readonly store: SettingsStore) {}

  async execute(): Promise<AffinityGraceSetting> {
    return toAffinityGraceSetting(await this.store.read('affinityGraceSeconds'));
  }
}
