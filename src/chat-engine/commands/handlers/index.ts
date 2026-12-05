import { ReadOauthLoginTokenHandler } from './read-oauth-login-token.handler';
import { RecomputeModelAllowanceSpendLimitFlagHandler } from './recompute-model-allowance-spend-limit-flag.handler';
import { RecomputeSpendLimitFlagHandler } from './recompute-spend-limit-flag.handler';

export const CommandHandlers = [
  RecomputeSpendLimitFlagHandler,
  RecomputeModelAllowanceSpendLimitFlagHandler,
  ReadOauthLoginTokenHandler,
];
