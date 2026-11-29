import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { toResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl-view';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';
import { SettingsStore } from '@/settings/providers/settings-store';
import { ShowResponseCacheTtlQuery } from '@/settings/queries/impl/show-response-cache-ttl.query';

@QueryHandler(ShowResponseCacheTtlQuery)
export class ShowResponseCacheTtlHandler implements IQueryHandler<ShowResponseCacheTtlQuery> {
  constructor(private readonly store: SettingsStore) {}

  async execute(): Promise<ResponseCacheTtlSetting> {
    return toResponseCacheTtlSetting(await this.store.read('responseCacheTtlSeconds'));
  }
}
