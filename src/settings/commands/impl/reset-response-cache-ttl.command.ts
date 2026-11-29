import { Command } from '@nestjs/cqrs';
import type { ResponseCacheTtlSetting } from '@/settings/models/response-cache-ttl';

export class ResetResponseCacheTtlCommand extends Command<ResponseCacheTtlSetting> {}
