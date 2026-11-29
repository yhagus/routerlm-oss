import { Command } from '@nestjs/cqrs';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';

export class ChangeResponseCacheTtlCommand extends Command<ResponseCacheTtlSetting> {
  constructor(readonly seconds: number) {
    super();
  }
}
