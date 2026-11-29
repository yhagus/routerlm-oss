import { Module } from '@nestjs/common';
import { RedisModule } from '@/redis/redis.module';
import { CommandHandlers } from './commands/handlers';
import { ResponseCache } from './providers/response-cache';
import { responseCacheCipherProvider } from './providers/response-cache-cipher';

@Module({
  imports: [RedisModule],
  providers: [ResponseCache, responseCacheCipherProvider, ...CommandHandlers],
  exports: [ResponseCache],
})
export class ResponseCacheModule {}
