import { type DynamicModule, Module } from '@nestjs/common';
import { RedisModule } from '@/redis/redis.module';
import { SpendLimitsModule } from '@/spend-limits/spend-limits.module';
import { UpstreamModule } from '@/upstream/upstream.module';
import { UsageModule } from '@/usage/usage.module';
import { ChatEngineInternalController } from './chat-engine-internal.controller';
import { CommandHandlers } from './commands/handlers';
import { ChatEngineEventConsumer } from './jobs/chat-engine-event-consumer';
import { AppliedChatEngineEvents } from './providers/applied-chat-engine-events';

@Module({
  imports: [RedisModule, SpendLimitsModule, UpstreamModule],
  providers: [...CommandHandlers],
})
export class ChatEngineModule {
  static overHttp(): DynamicModule {
    return { module: ChatEngineModule, controllers: [ChatEngineInternalController] };
  }

  static inWorker(): DynamicModule {
    return {
      module: ChatEngineModule,
      imports: [UsageModule.inWorker()],
      providers: [ChatEngineEventConsumer, AppliedChatEngineEvents],
    };
  }
}
