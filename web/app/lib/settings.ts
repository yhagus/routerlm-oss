export interface ErrorCaptureRetention {
  days: number;
  defaultDays: number;
  isDefault: boolean;
  min: number;
  max: number;
}

export interface ErrorCaptureImpact {
  deleteCount: number;
}

export const ERROR_CAPTURE_RETENTION_PATH = '/settings/error-capture-retention';

export interface TermsRiskProvidersSetting {
  allowed: boolean;
  defaultAllowed: boolean;
  isDefault: boolean;
}

export interface ConcurrencyWaitSetting {
  seconds: number;
  defaultSeconds: number;
  isDefault: boolean;
  min: number;
  max: number;
}

export const CONCURRENCY_WAIT_PATH = '/settings/concurrency-wait';

export interface AffinityIdleTimeSetting {
  minutes: number;
  defaultMinutes: number;
  isDefault: boolean;
  min: number;
  max: number;
}

export const AFFINITY_IDLE_TIME_PATH = '/settings/affinity-idle-time';

export interface AffinityGraceSetting {
  seconds: number;
  defaultSeconds: number;
  isDefault: boolean;
  min: number;
  max: number;
}

export const AFFINITY_GRACE_PATH = '/settings/affinity-grace';

export interface ResponseCacheTtlSetting {
  seconds: number;
  defaultSeconds: number;
  isDefault: boolean;
  min: number;
  max: number;
}

export const RESPONSE_CACHE_TTL_PATH = '/settings/response-cache-ttl';

export const SECONDS_PER_HOUR = 3600;

const SECONDS_PER_MINUTE = 60;

const hoursFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function hoursOf(seconds: number): number {
  return seconds / SECONDS_PER_HOUR;
}

export function formatCacheLifetime(seconds: number): string {
  if (seconds < SECONDS_PER_HOUR) return formatMinutes(Math.round(seconds / SECONDS_PER_MINUTE));
  const hours = hoursOf(seconds);
  return `${hoursFormat.format(hours)} ${hours === 1 ? 'hour' : 'hours'}`;
}

export const TERMS_RISK_PROVIDERS_PATH = '/settings/terms-risk-providers';

export interface PrivateUpstreamsSetting {
  allowed: boolean;
  defaultAllowed: boolean;
  isDefault: boolean;
}

export const PRIVATE_UPSTREAMS_PATH = '/settings/private-upstreams';

export interface GatewayUserAgentSetting {
  identifiesGateway: boolean;
  defaultIdentifiesGateway: boolean;
  isDefault: boolean;
}

export const GATEWAY_USER_AGENT_PATH = '/settings/gateway-user-agent';

export interface PromptCaptureSetting {
  capture: boolean;
  defaultCapture: boolean;
  isDefault: boolean;
}

export const PROMPT_CAPTURE_PATH = '/settings/capture-request-prompts';

export const TERMS_RISK_BLOCKED_HINT =
  'Turn on "Allow terms-risk providers" in Settings to use this Provider.';

export function formatDays(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

export function formatSeconds(seconds: number): string {
  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}

export function formatMinutes(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
