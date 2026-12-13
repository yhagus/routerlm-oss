import type { ParameterPolicy } from '@/db/schemas';
import {
  type EffortReason,
  type InferenceRequest,
  type ModelReasoning,
  REASONING_EFFORTS,
  type ReasoningEffort,
} from './internal-format';
import { applyParameterPolicy } from './parameter-policy';

export interface EffortResolution {
  request: InferenceRequest;
  requestedReasoningEffort: ReasoningEffort | null;
  reasoningEffortReason: EffortReason | null;
}

export function resolveAttemptEffort(
  client: InferenceRequest,
  policy: ParameterPolicy,
  support: ModelReasoning | null,
): EffortResolution | null {
  const request = applyParameterPolicy(client, policy);
  const requested = client.reasoning?.effort;
  const effort = request.reasoning?.effort;
  const cap = policy.caps?.reasoningEffort;
  const result: EffortResolution = {
    request,
    requestedReasoningEffort: requested ?? null,
    reasoningEffortReason: null,
  };
  if (effort && support && !support.efforts.includes(effort)) {
    const { efforts, defaultEffort } = support;
    let fallback = efforts.length === 1 ? efforts[0] : defaultEffort;
    if (
      cap &&
      (!fallback || REASONING_EFFORTS.indexOf(fallback) > REASONING_EFFORTS.indexOf(cap))
    ) {
      fallback = efforts.findLast(
        (level) => REASONING_EFFORTS.indexOf(level) <= REASONING_EFFORTS.indexOf(cap),
      );
      if (!fallback) return null;
    }
    request.reasoning =
      fallback || request.reasoning?.budgetTokens !== undefined
        ? { ...request.reasoning, effort: fallback }
        : undefined;
    result.reasoningEffortReason = 'unsupported';
  } else if (requested !== effort) {
    if (policy.forced?.reasoningEffort || policy.forced?.reasoningBudgetTokens !== undefined) {
      result.reasoningEffortReason = 'policy-forced';
    } else {
      result.reasoningEffortReason = requested ? 'policy-cap' : 'policy-default';
    }
  }
  return result;
}
