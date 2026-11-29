import { Query } from '@nestjs/cqrs';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';

export class ShowResponseCacheTtlQuery extends Query<ResponseCacheTtlSetting> {}
