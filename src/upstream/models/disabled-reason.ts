import { SIGN_IN_AGAIN_REASON } from '@/upstream/models/oauth-login';

export const DISABLING_REFUSAL_COUNT = 3;

export const DISABLE_CAUSES = ['refused-key', 'repeated-refusals', 'sign-in-again'] as const;
export type DisableCause = (typeof DISABLE_CAUSES)[number];

export function disabledReasonOf(cause: DisableCause, upstreamStatus: number | null): string {
  switch (cause) {
    case 'refused-key':
      return `The upstream refused this key (HTTP ${upstreamStatus ?? 'unknown'})`;
    case 'repeated-refusals':
      return `The upstream refused this account's requests ${DISABLING_REFUSAL_COUNT} times in a row (repeated refusals, HTTP 403)`;
    case 'sign-in-again':
      return SIGN_IN_AGAIN_REASON;
  }
}
