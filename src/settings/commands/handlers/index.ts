import { ChangeAffinityGraceHandler } from './change-affinity-grace.handler';
import { ChangeAffinityIdleTimeHandler } from './change-affinity-idle-time.handler';
import { ChangeConcurrencyWaitHandler } from './change-concurrency-wait.handler';
import { ChangeErrorCaptureRetentionHandler } from './change-error-capture-retention.handler';
import { ChangeGatewayUserAgentHandler } from './change-gateway-user-agent.handler';
import { ChangePrivateUpstreamsHandler } from './change-private-upstreams.handler';
import { ChangePromptCaptureHandler } from './change-prompt-capture.handler';
import { ChangeTermsRiskProvidersHandler } from './change-terms-risk-providers.handler';
import { ResetAffinityGraceHandler } from './reset-affinity-grace.handler';
import { ChangeResponseCacheTtlHandler } from './change-response-cache-ttl.handler';
import { ResetResponseCacheTtlHandler } from './reset-response-cache-ttl.handler';
import { ResetAffinityIdleTimeHandler } from './reset-affinity-idle-time.handler';
import { ResetConcurrencyWaitHandler } from './reset-concurrency-wait.handler';
import { ResetErrorCaptureRetentionHandler } from './reset-error-capture-retention.handler';
import { ResetGatewayUserAgentHandler } from './reset-gateway-user-agent.handler';
import { ResetPrivateUpstreamsHandler } from './reset-private-upstreams.handler';
import { ResetPromptCaptureHandler } from './reset-prompt-capture.handler';
import { ResetTermsRiskProvidersHandler } from './reset-terms-risk-providers.handler';

export const CommandHandlers = [
  ChangeErrorCaptureRetentionHandler,
  ResetErrorCaptureRetentionHandler,
  ChangeTermsRiskProvidersHandler,
  ResetTermsRiskProvidersHandler,
  ChangePrivateUpstreamsHandler,
  ResetPrivateUpstreamsHandler,
  ChangeGatewayUserAgentHandler,
  ResetGatewayUserAgentHandler,
  ChangePromptCaptureHandler,
  ResetPromptCaptureHandler,
  ChangeConcurrencyWaitHandler,
  ResetConcurrencyWaitHandler,
  ChangeAffinityIdleTimeHandler,
  ResetAffinityIdleTimeHandler,
  ChangeAffinityGraceHandler,
  ResetAffinityGraceHandler,
  ChangeResponseCacheTtlHandler,
  ResetResponseCacheTtlHandler,
];
