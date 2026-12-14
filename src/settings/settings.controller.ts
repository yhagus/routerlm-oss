import { Body, Delete, Get, Put, Query } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MaintainerOnly } from '@/auth/decorators/maintainer-only.decorator';
import { DashboardController } from '@/auth/decorators/dashboard-controller.decorator';
import { ChangeAffinityGraceCommand } from './commands/impl/change-affinity-grace.command';
import { ChangeAffinityIdleTimeCommand } from './commands/impl/change-affinity-idle-time.command';
import { ChangeConcurrencyWaitCommand } from './commands/impl/change-concurrency-wait.command';
import { ChangeErrorCaptureRetentionCommand } from './commands/impl/change-error-capture-retention.command';
import { ChangeGatewayUserAgentCommand } from './commands/impl/change-gateway-user-agent.command';
import { ChangePrivateUpstreamsCommand } from './commands/impl/change-private-upstreams.command';
import { ChangePromptCaptureCommand } from './commands/impl/change-prompt-capture.command';
import { ChangeTermsRiskProvidersCommand } from './commands/impl/change-terms-risk-providers.command';
import { ResetAffinityGraceCommand } from './commands/impl/reset-affinity-grace.command';
import { ChangeResponseCacheTtlCommand } from './commands/impl/change-response-cache-ttl.command';
import { ResetResponseCacheTtlCommand } from './commands/impl/reset-response-cache-ttl.command';
import { ResetAffinityIdleTimeCommand } from './commands/impl/reset-affinity-idle-time.command';
import { ResetConcurrencyWaitCommand } from './commands/impl/reset-concurrency-wait.command';
import { ResetErrorCaptureRetentionCommand } from './commands/impl/reset-error-capture-retention.command';
import { ResetGatewayUserAgentCommand } from './commands/impl/reset-gateway-user-agent.command';
import { ResetPrivateUpstreamsCommand } from './commands/impl/reset-private-upstreams.command';
import { ResetPromptCaptureCommand } from './commands/impl/reset-prompt-capture.command';
import { ResetTermsRiskProvidersCommand } from './commands/impl/reset-terms-risk-providers.command';
import type { AffinityGraceSetting } from './models/affinity-grace';
import type { ResponseCacheTtlSetting } from './models/response-cache-ttl';
import type { AffinityIdleTimeSetting } from './models/affinity-idle-time';
import type { ConcurrencyWaitSetting } from './models/concurrency-wait';
import type {
  ErrorCaptureRetention,
  ErrorCaptureRetentionImpact,
} from './models/error-capture-retention';
import type { PrivateUpstreamsSetting } from './models/private-upstreams';
import type { GatewayUserAgentSetting } from './models/gateway-user-agent';
import type { PromptCaptureSetting } from './models/prompt-capture';
import type { TermsRiskProvidersSetting } from './models/terms-risk-providers';
import { ShowAffinityGraceQuery } from './queries/impl/show-affinity-grace.query';
import { ShowResponseCacheTtlQuery } from './queries/impl/show-response-cache-ttl.query';
import { ShowAffinityIdleTimeQuery } from './queries/impl/show-affinity-idle-time.query';
import { CountCapturesExpiredByQuery } from './queries/impl/count-captures-expired-by.query';
import { ShowConcurrencyWaitQuery } from './queries/impl/show-concurrency-wait.query';
import { ShowErrorCaptureRetentionQuery } from './queries/impl/show-error-capture-retention.query';
import { ShowPrivateUpstreamsQuery } from './queries/impl/show-private-upstreams.query';
import { ShowGatewayUserAgentQuery } from './queries/impl/show-gateway-user-agent.query';
import { ShowPromptCaptureQuery } from './queries/impl/show-prompt-capture.query';
import { ShowTermsRiskProvidersQuery } from './queries/impl/show-terms-risk-providers.query';
import { type NewAffinityGrace, newAffinityGraceSchema } from './schemas/affinity-grace.schema';
import {
  type NewResponseCacheTtl,
  newResponseCacheTtlSchema,
} from './schemas/response-cache-ttl.schema';
import {
  type NewAffinityIdleTime,
  newAffinityIdleTimeSchema,
} from './schemas/affinity-idle-time.schema';
import {
  type NewConcurrencyWait,
  newConcurrencyWaitSchema,
} from './schemas/concurrency-wait.schema';
import {
  type NewPrivateUpstreams,
  newPrivateUpstreamsSchema,
} from './schemas/private-upstreams.schema';
import { type NewPromptCapture, newPromptCaptureSchema } from './schemas/prompt-capture.schema';
import {
  type NewRetention,
  newRetentionSchema,
  type RetentionImpactQuery,
  retentionImpactQuerySchema,
} from './schemas/retention-days.schema';
import {
  type NewTermsRiskProviders,
  newTermsRiskProvidersSchema,
} from './schemas/terms-risk-providers.schema';
import {
  type NewGatewayUserAgent,
  newGatewayUserAgentSchema,
} from './schemas/gateway-user-agent.schema';

@DashboardController('settings')
@MaintainerOnly()
export class SettingsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get('error-capture-retention')
  showErrorCaptureRetention(): Promise<ErrorCaptureRetention> {
    return this.queryBus.execute(new ShowErrorCaptureRetentionQuery());
  }

  @Get('error-capture-retention/impact')
  showErrorCaptureRetentionImpact(
    @Query({ schema: retentionImpactQuerySchema }) { days }: RetentionImpactQuery,
  ): Promise<ErrorCaptureRetentionImpact> {
    return this.queryBus.execute(new CountCapturesExpiredByQuery(days));
  }

  @Put('error-capture-retention')
  changeErrorCaptureRetention(
    @Body({ schema: newRetentionSchema }) { days }: NewRetention,
  ): Promise<ErrorCaptureRetention> {
    return this.commandBus.execute(new ChangeErrorCaptureRetentionCommand(days));
  }

  @Delete('error-capture-retention')
  resetErrorCaptureRetention(): Promise<ErrorCaptureRetention> {
    return this.commandBus.execute(new ResetErrorCaptureRetentionCommand());
  }

  @Get('terms-risk-providers')
  showTermsRiskProviders(): Promise<TermsRiskProvidersSetting> {
    return this.queryBus.execute(new ShowTermsRiskProvidersQuery());
  }

  @Put('terms-risk-providers')
  changeTermsRiskProviders(
    @Body({ schema: newTermsRiskProvidersSchema }) { allowed }: NewTermsRiskProviders,
  ): Promise<TermsRiskProvidersSetting> {
    return this.commandBus.execute(new ChangeTermsRiskProvidersCommand(allowed));
  }

  @Delete('terms-risk-providers')
  resetTermsRiskProviders(): Promise<TermsRiskProvidersSetting> {
    return this.commandBus.execute(new ResetTermsRiskProvidersCommand());
  }

  @Get('private-upstreams')
  showPrivateUpstreams(): Promise<PrivateUpstreamsSetting> {
    return this.queryBus.execute(new ShowPrivateUpstreamsQuery());
  }

  @Put('private-upstreams')
  changePrivateUpstreams(
    @Body({ schema: newPrivateUpstreamsSchema }) { allowed }: NewPrivateUpstreams,
  ): Promise<PrivateUpstreamsSetting> {
    return this.commandBus.execute(new ChangePrivateUpstreamsCommand(allowed));
  }

  @Delete('private-upstreams')
  resetPrivateUpstreams(): Promise<PrivateUpstreamsSetting> {
    return this.commandBus.execute(new ResetPrivateUpstreamsCommand());
  }

  @Get('gateway-user-agent')
  showGatewayUserAgent(): Promise<GatewayUserAgentSetting> {
    return this.queryBus.execute(new ShowGatewayUserAgentQuery());
  }

  @Put('gateway-user-agent')
  changeGatewayUserAgent(
    @Body({ schema: newGatewayUserAgentSchema }) { identifiesGateway }: NewGatewayUserAgent,
  ): Promise<GatewayUserAgentSetting> {
    return this.commandBus.execute(new ChangeGatewayUserAgentCommand(identifiesGateway));
  }

  @Delete('gateway-user-agent')
  resetGatewayUserAgent(): Promise<GatewayUserAgentSetting> {
    return this.commandBus.execute(new ResetGatewayUserAgentCommand());
  }

  @Get('capture-request-prompts')
  showPromptCapture(): Promise<PromptCaptureSetting> {
    return this.queryBus.execute(new ShowPromptCaptureQuery());
  }

  @Put('capture-request-prompts')
  changePromptCapture(
    @Body({ schema: newPromptCaptureSchema }) { capture }: NewPromptCapture,
  ): Promise<PromptCaptureSetting> {
    return this.commandBus.execute(new ChangePromptCaptureCommand(capture));
  }

  @Delete('capture-request-prompts')
  resetPromptCapture(): Promise<PromptCaptureSetting> {
    return this.commandBus.execute(new ResetPromptCaptureCommand());
  }

  @Get('concurrency-wait')
  showConcurrencyWait(): Promise<ConcurrencyWaitSetting> {
    return this.queryBus.execute(new ShowConcurrencyWaitQuery());
  }

  @Put('concurrency-wait')
  changeConcurrencyWait(
    @Body({ schema: newConcurrencyWaitSchema }) { seconds }: NewConcurrencyWait,
  ): Promise<ConcurrencyWaitSetting> {
    return this.commandBus.execute(new ChangeConcurrencyWaitCommand(seconds));
  }

  @Delete('concurrency-wait')
  resetConcurrencyWait(): Promise<ConcurrencyWaitSetting> {
    return this.commandBus.execute(new ResetConcurrencyWaitCommand());
  }

  @Get('affinity-idle-time')
  showAffinityIdleTime(): Promise<AffinityIdleTimeSetting> {
    return this.queryBus.execute(new ShowAffinityIdleTimeQuery());
  }

  @Put('affinity-idle-time')
  changeAffinityIdleTime(
    @Body({ schema: newAffinityIdleTimeSchema }) { minutes }: NewAffinityIdleTime,
  ): Promise<AffinityIdleTimeSetting> {
    return this.commandBus.execute(new ChangeAffinityIdleTimeCommand(minutes));
  }

  @Delete('affinity-idle-time')
  resetAffinityIdleTime(): Promise<AffinityIdleTimeSetting> {
    return this.commandBus.execute(new ResetAffinityIdleTimeCommand());
  }

  @Get('affinity-grace')
  showAffinityGrace(): Promise<AffinityGraceSetting> {
    return this.queryBus.execute(new ShowAffinityGraceQuery());
  }

  @Put('affinity-grace')
  changeAffinityGrace(
    @Body({ schema: newAffinityGraceSchema }) { seconds }: NewAffinityGrace,
  ): Promise<AffinityGraceSetting> {
    return this.commandBus.execute(new ChangeAffinityGraceCommand(seconds));
  }

  @Delete('affinity-grace')
  resetAffinityGrace(): Promise<AffinityGraceSetting> {
    return this.commandBus.execute(new ResetAffinityGraceCommand());
  }

  @Get('response-cache-ttl')
  showResponseCacheTtl(): Promise<ResponseCacheTtlSetting> {
    return this.queryBus.execute(new ShowResponseCacheTtlQuery());
  }

  @Put('response-cache-ttl')
  changeResponseCacheTtl(
    @Body({ schema: newResponseCacheTtlSchema }) { seconds }: NewResponseCacheTtl,
  ): Promise<ResponseCacheTtlSetting> {
    return this.commandBus.execute(new ChangeResponseCacheTtlCommand(seconds));
  }

  @Delete('response-cache-ttl')
  resetResponseCacheTtl(): Promise<ResponseCacheTtlSetting> {
    return this.commandBus.execute(new ResetResponseCacheTtlCommand());
  }
}
