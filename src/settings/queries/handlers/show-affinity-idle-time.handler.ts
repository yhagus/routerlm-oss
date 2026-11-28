import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { toAffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time-view';
import type { AffinityIdleTimeSetting } from '@/settings/models/affinity-idle-time';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ShowAffinityIdleTimeQuery } from '@/settings/queries/impl/show-affinity-idle-time.query';

@QueryHandler(ShowAffinityIdleTimeQuery)
export class ShowAffinityIdleTimeHandler implements IQueryHandler<ShowAffinityIdleTimeQuery> {
  constructor(private readonly store: SettingsStore) {}

  async execute(): Promise<AffinityIdleTimeSetting> {
    return toAffinityIdleTimeSetting(await this.store.read('affinityIdleMinutes'));
  }
}
