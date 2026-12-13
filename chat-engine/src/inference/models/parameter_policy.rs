use serde::Deserialize;
use serde_json::Value;

use crate::inference::models::internal_format::{
    InferenceRequest, Reasoning, ReasoningEffort, ServiceTier, TextPart,
};
use crate::snapshot::models::snapshot::{ModelReasoning, SnapshotRoute};

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ParameterPolicy {
    #[serde(default)]
    defaults: ParameterValues,
    #[serde(default)]
    forced: ParameterValues,
    #[serde(default)]
    caps: ParameterCaps,
    system_prompt: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParameterValues {
    temperature: Option<f64>,
    top_p: Option<f64>,
    max_output_tokens: Option<f64>,
    reasoning_effort: Option<String>,
    reasoning_budget_tokens: Option<f64>,
    stop_sequences: Option<Vec<String>>,
    service_tier: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParameterCaps {
    temperature: Option<f64>,
    top_p: Option<f64>,
    max_output_tokens: Option<f64>,
    reasoning_effort: Option<String>,
    reasoning_budget_tokens: Option<f64>,
}

#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum EffortReason {
    PolicyDefault,
    PolicyForced,
    PolicyCap,
    Unsupported,
    ProviderTranslation,
}

pub(crate) struct ResolvedEffort {
    pub(crate) effort: Option<ReasoningEffort>,
    pub(crate) reason: Option<EffortReason>,
}

impl ParameterPolicy {
    pub(crate) fn of(stored: &Value) -> Self {
        Self::deserialize(stored).unwrap_or_default()
    }

    pub(crate) fn for_route(&self, route: Option<&SnapshotRoute>) -> Self {
        let route_override = route
            .and_then(|route| route.parameter_policy_override.as_ref())
            .map(ParameterPolicy::of);
        effective_parameter_policy(self, route_override.as_ref())
    }

    fn effort_cap(&self) -> Option<ReasoningEffort> {
        self.caps
            .reasoning_effort
            .as_deref()
            .and_then(ReasoningEffort::of)
    }

    pub(crate) fn resolve_effort(
        &self,
        client: Option<Reasoning>,
        support: Option<&ModelReasoning>,
    ) -> Option<ResolvedEffort> {
        let requested = client.and_then(|value| value.effort);
        let effort = reasoning_under_policy(client, self).and_then(|value| value.effort);
        if let (Some(level), Some(model)) = (effort, support)
            && !model.efforts.contains(&level)
        {
            let fallback = match model.efforts.as_slice() {
                [only] => Some(*only),
                _ => model.default_effort,
            };
            let effort = match self.effort_cap() {
                Some(limit) if fallback.is_none_or(|value| value > limit) => Some(
                    model
                        .efforts
                        .iter()
                        .copied()
                        .rfind(|value| *value <= limit)?,
                ),
                _ => fallback,
            };
            return Some(ResolvedEffort {
                effort,
                reason: Some(EffortReason::Unsupported),
            });
        }
        let reason = if requested == effort {
            None
        } else if reasoning_of(&self.forced).is_some() {
            Some(EffortReason::PolicyForced)
        } else if requested.is_some() {
            Some(EffortReason::PolicyCap)
        } else {
            Some(EffortReason::PolicyDefault)
        };
        Some(ResolvedEffort { effort, reason })
    }
}

pub(crate) fn apply_parameter_policy(
    request: &InferenceRequest,
    policy: &ParameterPolicy,
) -> InferenceRequest {
    let mut policed = request.clone();
    if let Some(system_prompt) = policy
        .system_prompt
        .as_ref()
        .filter(|prompt| !prompt.is_empty())
    {
        policed
            .system
            .insert(0, TextPart::new(system_prompt.clone()));
    }
    policed.temperature = number_under_policy(
        request.temperature,
        policy.forced.temperature,
        policy.defaults.temperature,
        policy.caps.temperature,
    );
    policed.top_p = number_under_policy(
        request.top_p,
        policy.forced.top_p,
        policy.defaults.top_p,
        policy.caps.top_p,
    );
    policed.max_output_tokens = number_under_policy(
        request.max_output_tokens,
        policy.forced.max_output_tokens,
        policy.defaults.max_output_tokens,
        policy.caps.max_output_tokens,
    );
    policed.stop_sequences = policy
        .forced
        .stop_sequences
        .clone()
        .or_else(|| request.stop_sequences.clone())
        .or_else(|| policy.defaults.stop_sequences.clone());
    policed.service_tier = tier_of(&policy.forced)
        .or(request.service_tier)
        .or_else(|| tier_of(&policy.defaults));
    if let Some(reasoning) = reasoning_under_policy(request.reasoning, policy) {
        policed.reasoning = Some(reasoning);
    }
    policed
}

fn effective_parameter_policy(
    model_policy: &ParameterPolicy,
    route_override: Option<&ParameterPolicy>,
) -> ParameterPolicy {
    let Some(route_override) = route_override else {
        return model_policy.clone();
    };
    let from = |sets: bool| if sets { route_override } else { model_policy };
    let temperature = from(
        route_override.defaults.temperature.is_some()
            || route_override.forced.temperature.is_some()
            || route_override.caps.temperature.is_some(),
    );
    let top_p = from(
        route_override.defaults.top_p.is_some()
            || route_override.forced.top_p.is_some()
            || route_override.caps.top_p.is_some(),
    );
    let max_output_tokens = from(
        route_override.defaults.max_output_tokens.is_some()
            || route_override.forced.max_output_tokens.is_some()
            || route_override.caps.max_output_tokens.is_some(),
    );
    let reasoning_effort = from(
        route_override.defaults.reasoning_effort.is_some()
            || route_override.forced.reasoning_effort.is_some()
            || route_override.caps.reasoning_effort.is_some(),
    );
    let reasoning_budget_tokens = from(
        route_override.defaults.reasoning_budget_tokens.is_some()
            || route_override.forced.reasoning_budget_tokens.is_some()
            || route_override.caps.reasoning_budget_tokens.is_some(),
    );
    let stop_sequences = from(
        route_override.defaults.stop_sequences.is_some()
            || route_override.forced.stop_sequences.is_some(),
    );
    let service_tier = from(
        route_override.defaults.service_tier.is_some()
            || route_override.forced.service_tier.is_some(),
    );
    let values_of = |pick: fn(&ParameterPolicy) -> &ParameterValues| ParameterValues {
        temperature: pick(temperature).temperature,
        top_p: pick(top_p).top_p,
        max_output_tokens: pick(max_output_tokens).max_output_tokens,
        reasoning_effort: pick(reasoning_effort).reasoning_effort.clone(),
        reasoning_budget_tokens: pick(reasoning_budget_tokens).reasoning_budget_tokens,
        stop_sequences: pick(stop_sequences).stop_sequences.clone(),
        service_tier: pick(service_tier).service_tier.clone(),
    };
    ParameterPolicy {
        defaults: values_of(|policy| &policy.defaults),
        forced: values_of(|policy| &policy.forced),
        caps: ParameterCaps {
            temperature: temperature.caps.temperature,
            top_p: top_p.caps.top_p,
            max_output_tokens: max_output_tokens.caps.max_output_tokens,
            reasoning_effort: reasoning_effort.caps.reasoning_effort.clone(),
            reasoning_budget_tokens: reasoning_budget_tokens.caps.reasoning_budget_tokens,
        },
        system_prompt: route_override
            .system_prompt
            .clone()
            .or_else(|| model_policy.system_prompt.clone()),
    }
}

fn number_under_policy(
    client: Option<f64>,
    forced: Option<f64>,
    default: Option<f64>,
    cap: Option<f64>,
) -> Option<f64> {
    let value = forced.or(client).or(default)?;
    Some(cap.map_or(value, |cap| value.min(cap)))
}

fn tier_of(values: &ParameterValues) -> Option<ServiceTier> {
    values.service_tier.as_deref().and_then(ServiceTier::of)
}

fn reasoning_under_policy(
    client: Option<Reasoning>,
    policy: &ParameterPolicy,
) -> Option<Reasoning> {
    let mut reasoning = reasoning_of(&policy.forced)
        .or(client)
        .or_else(|| reasoning_of(&policy.defaults))?;
    if let (Some(effort), Some(cap)) = (reasoning.effort, policy.effort_cap()) {
        reasoning.effort = Some(effort.min(cap));
    }
    if let (Some(budget), Some(cap)) =
        (reasoning.budget_tokens, policy.caps.reasoning_budget_tokens)
    {
        reasoning.budget_tokens = Some(budget.min(cap));
    }
    Some(reasoning)
}

fn reasoning_of(values: &ParameterValues) -> Option<Reasoning> {
    let reasoning = Reasoning {
        effort: values
            .reasoning_effort
            .as_deref()
            .and_then(ReasoningEffort::of),
        budget_tokens: values.reasoning_budget_tokens,
    };
    (reasoning.effort.is_some() || reasoning.budget_tokens.is_some()).then_some(reasoning)
}
