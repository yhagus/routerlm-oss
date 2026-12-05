import { ReadOauthLoginTokenHandler } from './read-oauth-login-token.handler';
import { RecomputeSpendLimitFlagHandler } from './recompute-spend-limit-flag.handler';

export const CommandHandlers = [RecomputeSpendLimitFlagHandler, ReadOauthLoginTokenHandler];
