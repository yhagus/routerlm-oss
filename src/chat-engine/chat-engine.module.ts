import { Module } from '@nestjs/common';
import { RedisModule } from '@/redis/redis.module';
import { SpendLimitsModule } from '@/spend-limits/spend-limits.module';
import { UsageWriter } from '@/usage/providers/usage-writer';
import { ChatEngineEventConsumer } from './jobs/chat-engine-event-consumer';

@Module({
  imports: [RedisModule, SpendLimitsModule],
  providers: [ChatEngineEventConsumer, UsageWriter],
})
export class ChatEngineModule {}
