import { BullModule } from '@nestjs/bullmq';
import { AuthenticationModule } from '@nestjs/authentication';
import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { DrizzleModule } from '@nestjs/drizzle';
import { MailEvents } from '@nestjs/mail';
import { drizzle } from 'drizzle-orm/node-postgres';
import { ChatEngineModule } from '@/chat-engine/chat-engine.module';
import { type Env, envSchema } from '@/config/schemas/env.schema';
import { ControlPlaneModule } from '@/control-plane/control-plane.module';
import { relations } from '@/db/schemas/relations';
import {
  ErrorCaptureRetention,
  ErrorCaptureRetentionProcessor,
} from '@/error-captures/jobs/error-capture-retention';
import { InferenceModule } from '@/inference/inference.module';
import { LibsModule } from '@/libs/libs.module';
import { MailDispatch } from '@/mail/jobs/mail-dispatch';
import { EmailSettingsStore } from '@/mail/providers/email-settings-store';
import { SmtpSender } from '@/mail/providers/smtp-sender';
import {
  PlanReadingSchedule,
  PlanReadingScheduleProcessor,
} from '@/plans/jobs/plan-reading-schedule';
import { PlansModule } from '@/plans/plans.module';
import { PingProcessor } from '@/queue/jobs/ping.processor';
import { QUEUE_NAMES } from '@/queue/models/queue-names';
import {
  QuotaReadingSchedule,
  QuotaReadingScheduleProcessor,
} from '@/quota-meters/jobs/quota-reading-schedule';
import { QuotaMetersModule } from '@/quota-meters/quota-meters.module';
import { RedisModule } from '@/redis/redis.module';
import { SettingsModule } from '@/settings/settings.module';
import { SnapshotPublisher } from '@/snapshot/providers/snapshot-publisher';
import { SnapshotModule } from '@/snapshot/snapshot.module';
import { SpendLimitsModule } from '@/spend-limits/spend-limits.module';
import { OauthSignInPollingProcessor } from '@/upstream/jobs/oauth-sign-in-polling';
import { providerKeyCipherProvider } from '@/upstream/providers/provider-key-cipher';
import { UpstreamModule } from '@/upstream/upstream.module';
import { UsageModule } from '@/usage/usage.module';
import { UsageProcessor } from '@/usage/jobs/usage.processor';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
        relations,
      }),
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: { url: config.get('REDIS_URL', { infer: true }) },
      }),
    }),
    BullModule.registerQueue(...QUEUE_NAMES.map((name) => ({ name }))),
    CqrsModule.forRoot(),
    ChatEngineModule.inWorker(),
    LibsModule,
    InferenceModule,
    PlansModule,
    QuotaMetersModule,
    RedisModule,
    SettingsModule,
    SnapshotModule,
    SpendLimitsModule,
    UpstreamModule,
    UsageModule.inWorker(),
  ],
  providers: [
    MailDispatch,
    EmailSettingsStore,
    providerKeyCipherProvider,
    MailEvents,
    SmtpSender,
    PingProcessor,
    UsageProcessor,
    ErrorCaptureRetention,
    ErrorCaptureRetentionProcessor,
    QuotaReadingSchedule,
    QuotaReadingScheduleProcessor,
    PlanReadingSchedule,
    PlanReadingScheduleProcessor,
    OauthSignInPollingProcessor,
    SnapshotPublisher,
  ],
})
export class WorkerModule {
  static withControlPlane(): DynamicModule {
    return {
      module: WorkerModule,
      imports: [AuthenticationModule.forRoot({}), ControlPlaneModule.overGrpc()],
    };
  }
}
