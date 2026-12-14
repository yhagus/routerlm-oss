import { CountCapturesExpiredByHandler } from './count-captures-expired-by.handler';
import { ShowAffinityGraceHandler } from './show-affinity-grace.handler';
import { ShowResponseCacheTtlHandler } from './show-response-cache-ttl.handler';
import { ShowAffinityIdleTimeHandler } from './show-affinity-idle-time.handler';
import { ShowConcurrencyWaitHandler } from './show-concurrency-wait.handler';
import { ShowErrorCaptureRetentionHandler } from './show-error-capture-retention.handler';
import { ShowGatewayUserAgentHandler } from './show-gateway-user-agent.handler';
import { ShowPrivateUpstreamsHandler } from './show-private-upstreams.handler';
import { ShowPromptCaptureHandler } from './show-prompt-capture.handler';
import { ShowTermsRiskProvidersHandler } from './show-terms-risk-providers.handler';

export const QueryHandlers = [
  ShowErrorCaptureRetentionHandler,
  CountCapturesExpiredByHandler,
  ShowTermsRiskProvidersHandler,
  ShowPrivateUpstreamsHandler,
  ShowGatewayUserAgentHandler,
  ShowPromptCaptureHandler,
  ShowConcurrencyWaitHandler,
  ShowAffinityIdleTimeHandler,
  ShowAffinityGraceHandler,
  ShowResponseCacheTtlHandler,
];
