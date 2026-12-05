import { Module } from '@nestjs/common';
import { RedisModule } from '@/redis/redis.module';
import { SpendLimitsModule } from '@/spend-limits/spend-limits.module';
import { UpstreamModule } from '@/upstream/upstream.module';
import { UsageWriter } from '@/usage/providers/usage-writer';
import { ChatEngineEventConsumer } from './jobs/chat-engine-event-consumer';
import { AppliedChatEngineEvents } from './providers/applied-chat-engine-events';

@Module({
  imports: [RedisModule, SpendLimitsModule, UpstreamModule],
  providers: [ChatEngineEventConsumer, AppliedChatEngineEvents, UsageWriter],
})
export class ChatEngineModule {}
