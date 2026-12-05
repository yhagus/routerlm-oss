//! Which Routes can serve a request and which Provider Accounts serve a Route,
//! the counterpart of `src/inference/models/route-selection.ts` and
//! `plan-coverage.ts`.

use std::sync::Arc;

use crate::inference::models::internal_format::{
    AssistantContentPart, InferenceMessage, InferenceRequest, ResponseFormat, UserContentPart,
};
use crate::snapshot::models::snapshot::{
    SnapshotEndpoint, SnapshotModel, SnapshotProviderAccount, SnapshotRoute, SnapshotUpstreamModel,
};

const CHARACTERS_PER_TOKEN: usize = 4;

/// The upstream Protocols Nest has a converter for (`UPSTREAM_PROTOCOL_CONVERTERS`).
/// Route selection counts them all, as Nest does, so both engines pick the
/// same Routes; an Attempt on one the engine cannot speak yet fails then.
const CHAT_UPSTREAM_PROTOCOLS: [&str; 3] =
    ["openai-chat", "anthropic-messages", "openai-responses"];

/// A Route (or, for Direct Upstream Access, none) and its Upstream Model.
#[derive(Clone, Debug)]
pub(crate) struct AttemptPath<'s> {
    pub(crate) route: Option<&'s SnapshotRoute>,
    pub(crate) upstream_model: Arc<SnapshotUpstreamModel>,
}

/// A path and the Provider Account one Attempt on it uses.
#[derive(Clone, Debug)]
pub(crate) struct AttemptTarget<'s> {
    pub(crate) route: Option<&'s SnapshotRoute>,
    pub(crate) upstream_model: Arc<SnapshotUpstreamModel>,
    /// Index into the Provider's accounts.
    provider_account_index: usize,
}

impl AttemptTarget<'_> {
    pub(crate) fn provider_account(&self) -> &SnapshotProviderAccount {
        &self.upstream_model.provider.provider_accounts[self.provider_account_index]
    }
}

/// `capableRoutes`: the enabled Routes, in order, whose Upstream Model can
/// serve the request.
pub(crate) fn capable_routes<'s>(
    model: &'s SnapshotModel,
    request: &InferenceRequest,
) -> Vec<AttemptPath<'s>> {
    model
        .routes
        .iter()
        .filter(|route| route.is_enabled && can_serve(&route.upstream_model, request))
        .map(|route| AttemptPath {
            route: Some(route),
            upstream_model: Arc::clone(&route.upstream_model),
        })
        .collect()
}

/// `canServe`.
pub(crate) fn can_serve(
    upstream_model: &SnapshotUpstreamModel,
    request: &InferenceRequest,
) -> bool {
    let needed_context =
        estimated_prompt_tokens(request) as f64 + request.max_output_tokens.unwrap_or(0.0);
    upstream_model.is_usable()
        && endpoint_of(upstream_model, None)
            .is_some_and(|endpoint| CHAT_UPSTREAM_PROTOCOLS.contains(&endpoint.protocol.as_str()))
        && required_capabilities(request).iter().all(|capability| {
            upstream_model
                .capabilities
                .iter()
                .any(|held| held == capability)
        })
        && upstream_model
            .context_size
            .is_none_or(|context_size| needed_context <= context_size)
}

/// `endpointOf`: the Provider Endpoint of the preferred Protocol when the
/// Upstream Model lists it, else of its first Protocol, else of its Kind.
pub(crate) fn endpoint_of<'u>(
    upstream_model: &'u SnapshotUpstreamModel,
    preferred_protocol: Option<&str>,
) -> Option<&'u SnapshotEndpoint> {
    let endpoints = &upstream_model.provider.endpoints;
    let chosen = upstream_model
        .protocols
        .iter()
        .find(|protocol| Some(protocol.as_str()) == preferred_protocol)
        .or_else(|| upstream_model.protocols.first());
    match chosen {
        None => endpoints
            .iter()
            .find(|endpoint| endpoint.kind == upstream_model.kind),
        Some(chosen) => endpoints
            .iter()
            .find(|endpoint| &endpoint.protocol == chosen),
    }
}

/// A Provider Account that serves a path, and where it sits in its
/// Provider's accounts.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ServingAccount<'p> {
    pub(crate) index: usize,
    pub(crate) account: &'p SnapshotProviderAccount,
}

/// `servingProviderAccounts`: the path's enabled accounts whose Plan covers
/// the model, in priority order.
pub(crate) fn serving_provider_accounts<'p>(path: &'p AttemptPath<'_>) -> Vec<ServingAccount<'p>> {
    path.upstream_model
        .provider
        .provider_accounts
        .iter()
        .enumerate()
        .filter(|(_, account)| {
            account.is_enabled && !is_outside_plan_coverage(account, &path.upstream_model)
        })
        .map(|(index, account)| ServingAccount { index, account })
        .collect()
}

/// `attemptTargets`: each path's accounts in the order `accounts_in_order`
/// gives (the indices of [`ServingAccount`]).
pub(crate) fn attempt_targets<'s>(
    paths: &[AttemptPath<'s>],
    accounts_in_order: impl Fn(&AttemptPath<'s>) -> Vec<usize>,
) -> Vec<AttemptTarget<'s>> {
    let mut targets = Vec::new();
    for path in paths {
        for provider_account_index in accounts_in_order(path) {
            targets.push(AttemptTarget {
                route: path.route,
                upstream_model: Arc::clone(&path.upstream_model),
                provider_account_index,
            });
        }
    }
    targets
}

/// `isOutsidePlanCoverage`.
fn is_outside_plan_coverage(
    account: &SnapshotProviderAccount,
    upstream_model: &SnapshotUpstreamModel,
) -> bool {
    match (&account.plan, &upstream_model.plan_coverage) {
        (Some(plan), Some(coverage)) if !account.pays_beyond_plan => !coverage.contains(plan),
        _ => false,
    }
}

fn required_capabilities(request: &InferenceRequest) -> Vec<&'static str> {
    let mut required = Vec::new();
    let has_image = request.messages.iter().any(|message| match message {
        InferenceMessage::User { content } | InferenceMessage::Tool { content, .. } => content
            .iter()
            .any(|part| matches!(part, UserContentPart::Image { .. })),
        InferenceMessage::Assistant { .. } => false,
    });
    if has_image {
        required.push("vision");
    }
    if !request.tools.is_empty() {
        required.push("tools");
    }
    if request.reasoning.is_some() {
        required.push("reasoning");
    }
    if matches!(
        request.response_format,
        Some(ResponseFormat::JsonSchema { .. })
    ) {
        required.push("structured-output");
    }
    required
}

/// `estimatedPromptTokens`: characters (UTF-16 code units, as JavaScript
/// counts them) over four.
fn estimated_prompt_tokens(request: &InferenceRequest) -> usize {
    let length = |text: &str| text.encode_utf16().count();
    let mut characters: usize = request.system.iter().map(|part| length(&part.text)).sum();
    for message in &request.messages {
        match message {
            InferenceMessage::User { content } | InferenceMessage::Tool { content, .. } => {
                for part in content {
                    if let UserContentPart::Text(text) = part {
                        characters += length(&text.text);
                    }
                }
            }
            InferenceMessage::Assistant { content } => {
                for part in content {
                    characters += match part {
                        AssistantContentPart::Text(text) => length(&text.text),
                        AssistantContentPart::Reasoning { text, .. } => length(text),
                        AssistantContentPart::ToolCall(call) => length(&call.arguments),
                    };
                }
            }
        }
    }
    characters / CHARACTERS_PER_TOKEN
}
