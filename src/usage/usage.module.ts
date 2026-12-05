import { type DynamicModule, Module } from '@nestjs/common';
import { QueueModule } from '@/queue/queue.module';
import { SpendLimitsModule } from '@/spend-limits/spend-limits.module';
import { QueryHandlers } from './queries/handlers';
import { UsageController } from './usage.controller';
import { UsageProducer } from './jobs/usage.producer';
import { UsageWriter } from './providers/usage-writer';

@Module({})
export class UsageModule {
  private static readonly sharedOverHttp: DynamicModule = {
    module: UsageModule,
    imports: [QueueModule],
    controllers: [UsageController],
    providers: [UsageProducer, ...QueryHandlers],
    exports: [UsageProducer],
  };

  private static readonly sharedInWorker: DynamicModule = {
    module: UsageModule,
    imports: [SpendLimitsModule],
    providers: [UsageWriter],
    exports: [UsageWriter],
  };

  static overHttp(): DynamicModule {
    return UsageModule.sharedOverHttp;
  }

  static inWorker(): DynamicModule {
    return UsageModule.sharedInWorker;
  }
}
