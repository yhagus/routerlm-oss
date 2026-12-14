import { ConfigureWarmUpHandler } from './configure-warm-up.handler';
import { WarmUpHandler } from './warm-up.handler';
import { ReadProviderAccountQuotaHandler } from './read-provider-account-quota.handler';
import { RefreshUsageResetsHandler } from './refresh-usage-resets.handler';
import { UseUsageResetHandler } from './use-usage-reset.handler';

export const CommandHandlers = [
  WarmUpHandler,
  ConfigureWarmUpHandler,
  ReadProviderAccountQuotaHandler,
  RefreshUsageResetsHandler,
  UseUsageResetHandler,
];
