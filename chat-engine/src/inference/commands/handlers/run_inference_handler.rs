//! Serves one chat request, the counterpart of
//! `src/inference/commands/handlers/run-inference.handler.ts`: parse, resolve
//! the destination, run the Attempts, write the answer.
//!
//! Extension points for the tickets that follow, in the order Nest runs them:
//! Spend Limit and Request Rate before parsing (`CALLER LIMITS` below), the
//! Response Cache lookup and the Concurrency Limit wait between resolving and
//! serving (`RESPONSE CACHE`, `CONCURRENCY`). A streamed answer is relayed by
//! `relay_stream`.

use std::sync::Arc;
use std::time::Duration;

use axum::body::Bytes;
use axum::http::HeaderMap;
use serde_json::Value;
use time::OffsetDateTime;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::inference::models::attempt_failure::gateway_error_for;
use crate::inference::models::automatic_cache_breakpoints::{
    DEFAULT_CACHE_MARKER_LIMIT, with_automatic_cache_breakpoints,
};
use crate::inference::models::destination::{
    ClientModelTarget, Destination, assert_kind_served_here, client_model_target_of,
};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::InferenceRequest;
use crate::inference::models::parameter_policy::{
    ParameterPolicy, apply_parameter_policy, effective_parameter_policy,
};
use crate::inference::models::prompt_cache_key::{conversation_fingerprint_of, prompt_cache_key};
use crate::inference::models::route_selection::{
    AttemptPath, AttemptTarget, can_serve, capable_routes, endpoint_of,
};
use crate::inference::models::service_tier::service_tier_sent_to;
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::protocols::client_protocol_converter::{
    ClientProtocolConverter, ClientStreamWriter, ResponseContext,
};
use crate::inference::protocols::converters::{
    quirks_sent_through, upstream_auth_headers, upstream_protocol_converter,
};
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamProtocolConverter, UpstreamTarget,
};
use crate::inference::providers::attempt_runner::{
    AnswerError, AttemptRunner, AttemptSender, PreparedAttempt, after_failed_attempt,
};
use crate::inference::providers::upstream_client::{
    AttemptError, AttemptTimeouts, DEFAULT_TIMEOUTS, UpstreamCall, UpstreamClient, UpstreamStream,
};
use crate::libs::models::js_json::to_js_json;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotModel, SnapshotUpstreamModel};

/// The Kind the chat endpoints serve (`CLIENT_PROTOCOL_KINDS`).
const CHAT_KIND: &str = "chat";
const CACHE_CONTROL: &str = "cache-control";
const NO_CACHE_DIRECTIVE: &str = "no-cache";
const ANTHROPIC_MESSAGES_PROTOCOL: &str = "anthropic-messages";

/// The providers a chat request uses.
pub(crate) struct InferenceProviders {
    pub(crate) attempts: AttemptRunner,
    pub(crate) upstream: UpstreamClient,
}

/// `ResponseCacheOutcome`, sent as `x-routerlm-response-cache`.
#[derive(Clone, Copy, Debug)]
pub(crate) enum ResponseCacheOutcome {
    Miss,
    Bypass,
}

impl ResponseCacheOutcome {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Miss => "miss",
            Self::Bypass => "bypass",
        }
    }
}

/// A served request's answer: JSON, or a stream still to relay.
pub(crate) enum InferenceAnswer<'s> {
    Json {
        json: String,
        response_cache: Option<ResponseCacheOutcome>,
    },
    Stream(Box<StreamedAnswer<'s>>),
}

/// An Attempt's answer, before it is written for the client.
enum ChatAnswer {
    Response(Value),
    Stream(Box<OpenedStream>),
}

/// An opened upstream stream and the writer of the client's events.
struct OpenedStream {
    upstream: UpstreamStream,
    writer: Box<dyn ClientStreamWriter>,
}

/// An opened upstream stream, the writer of the client's events, and the
/// Attempt it belongs to (Nest's stream `AttemptResult`).
pub(crate) struct StreamedAnswer<'s> {
    upstream: UpstreamStream,
    writer: Box<dyn ClientStreamWriter>,
    target: AttemptTarget<'s>,
}

/// How a relayed stream ended for the client.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum RelayEnd {
    Relayed,
    ClientCancelled,
}

/// One chat request an API Key sent.
pub(crate) struct RunInference<'r> {
    pub(crate) converter: &'static dyn ClientProtocolConverter,
    pub(crate) body: Option<&'r Value>,
    pub(crate) principal: &'r ApiKeyPrincipal,
    pub(crate) headers: &'r HeaderMap,
    pub(crate) client_gone: &'r CancellationToken,
}

/// `execute`, up to the answer's text or its stream; the caller relays a
/// stream and records the Usage Log.
pub(crate) async fn execute<'s>(
    providers: &InferenceProviders,
    snapshot: &'s Snapshot,
    command: RunInference<'_>,
    meter: &mut UsageMeter,
) -> Result<InferenceAnswer<'s>, AnswerError> {
    // CALLER LIMITS: Spend Limit, then Request Rate (`CallerLimits.assertWithinLimits`).
    let client_request = command
        .converter
        .parse_request(command.body)
        .map_err(AnswerError::Gateway)?;
    meter.request_parsed(client_request.stream.is_some());
    meter.tools_defined(client_request.tools.len());
    let destination = resolve_named_model(snapshot, &client_request, command.principal, meter)
        .map_err(AnswerError::Gateway)?;
    // RESPONSE CACHE: lookup for an eligible request (`ResponseCache.lookup`), then
    // CONCURRENCY: the API Key's slot (`CallerLimits.waitForSlot`).
    let response_cache =
        response_cache_outcome_of(command.principal, &client_request, command.headers);
    let answer = serve(
        providers,
        snapshot,
        &command,
        &client_request,
        &destination,
        meter,
    )
    .await?;
    Ok(match answer {
        (ChatAnswer::Response(body), _) => InferenceAnswer::Json {
            json: to_js_json(&body),
            response_cache,
        },
        (ChatAnswer::Stream(opened), target) => {
            let OpenedStream { upstream, writer } = *opened;
            InferenceAnswer::Stream(Box::new(StreamedAnswer {
                upstream,
                writer,
                target,
            }))
        }
    })
}

/// `relayStream`: the stream's events written for the client, then its end,
/// or the error event of an upstream that broke off (no Fallback once the
/// client has bytes). Ends early, without a word, when the client leaves.
pub(crate) async fn relay_stream(
    streamed: Box<StreamedAnswer<'_>>,
    converter: &'static dyn ClientProtocolConverter,
    snapshot: &Snapshot,
    meter: &mut UsageMeter,
    client: &mpsc::Sender<Bytes>,
) -> RelayEnd {
    let StreamedAnswer {
        mut upstream,
        mut writer,
        target,
    } = *streamed;
    let mut text = writer.start();
    loop {
        let batch = tokio::select! {
            biased;
            () = client.closed() => return RelayEnd::ClientCancelled,
            batch = upstream.next_batch() => batch,
        };
        let events = match batch {
            Ok(Some(events)) => events,
            Ok(None) => break,
            Err(failure) => {
                meter.attempt_failed(&failure);
                after_failed_attempt(&failure, &target);
                let error = gateway_error_for(&failure);
                meter.failed_with(&error);
                text.push_str(&converter.write_stream_error(&error));
                return send_text(client, meter, text).await;
            }
        };
        for event in &events {
            meter.stream_event_relayed(event, snapshot);
            match writer.write(event) {
                Ok(written) => text.push_str(&written),
                Err(error) => {
                    meter.attempt_interrupted();
                    meter.failed_with(&error);
                    text.push_str(&converter.write_stream_error(&error));
                    return send_text(client, meter, text).await;
                }
            }
        }
        if send_text(client, meter, std::mem::take(&mut text)).await == RelayEnd::ClientCancelled {
            return RelayEnd::ClientCancelled;
        }
    }
    meter.attempt_succeeded();
    text.push_str(&writer.end());
    send_text(client, meter, text).await
}

/// `encodedFor` and the `yield`: counts the bytes, then hands them to the
/// client. Empty text sends nothing.
async fn send_text(client: &mpsc::Sender<Bytes>, meter: &mut UsageMeter, text: String) -> RelayEnd {
    if text.is_empty() {
        return RelayEnd::Relayed;
    }
    meter.response_written(text.len());
    match client.send(Bytes::from(text)).await {
        Ok(()) => RelayEnd::Relayed,
        Err(_closed) => RelayEnd::ClientCancelled,
    }
}

/// `responseCacheUseOf` for a named Model on a chat Protocol: whether the
/// answer would be looked up (`miss`) or the client skipped the lookup
/// (`bypass`). `None` for a request the Response Cache never keeps.
fn response_cache_outcome_of(
    principal: &ApiKeyPrincipal,
    request: &InferenceRequest,
    headers: &HeaderMap,
) -> Option<ResponseCacheOutcome> {
    if !principal.has_response_cache || request.stream.is_some() {
        return None;
    }
    let is_lookup_skipped = headers
        .get(CACHE_CONTROL)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value
                .split(',')
                .any(|directive| directive.trim().eq_ignore_ascii_case(NO_CACHE_DIRECTIVE))
        });
    Some(if is_lookup_skipped {
        ResponseCacheOutcome::Bypass
    } else {
        ResponseCacheOutcome::Miss
    })
}

/// `resolveNamedModel`.
fn resolve_named_model<'s>(
    snapshot: &'s Snapshot,
    request: &InferenceRequest,
    principal: &ApiKeyPrincipal,
    meter: &mut UsageMeter,
) -> Result<Destination<'s>, GatewayError> {
    meter.model_requested(&request.model);
    let model = match client_model_target_of(snapshot, &request.model, principal)? {
        ClientModelTarget::UpstreamModel(upstream_model) => {
            return resolve_upstream_model(upstream_model, request);
        }
        ClientModelTarget::Model(model) => model,
    };
    meter.model_resolved(&model.id, &model.name);
    assert_kind_served_here(&format!("Model \"{}\"", model.name), &model.kind, CHAT_KIND)?;
    let policed = apply_parameter_policy(request, &ParameterPolicy::of(&model.parameter_policy));
    let paths = capable_routes(model, &policed);
    if paths.is_empty() {
        return Err(GatewayError::client(
            GatewayErrorCode::NoCapableRoute,
            format!(
                "No Route of the Model \"{}\" supports what this request needs",
                model.name
            ),
        ));
    }
    Ok(Destination {
        model: Some(model),
        id: model.id.clone(),
        name: model.name.clone(),
        paths,
    })
}

/// `resolveUpstreamModel` through `upstreamModelServedHere`.
fn resolve_upstream_model<'s>(
    upstream_model: Arc<SnapshotUpstreamModel>,
    request: &InferenceRequest,
) -> Result<Destination<'s>, GatewayError> {
    if !upstream_model.is_usable() {
        return Err(GatewayError::client(
            GatewayErrorCode::ModelNotFound,
            format!(
                "The Upstream Model \"{}\" does not exist",
                upstream_model.id
            ),
        ));
    }
    assert_kind_served_here(
        &format!("Upstream Model \"{}\"", upstream_model.upstream_model_id),
        &upstream_model.kind,
        CHAT_KIND,
    )?;
    if !can_serve(&upstream_model, request) {
        return Err(GatewayError::client(
            GatewayErrorCode::NoCapableRoute,
            format!(
                "The Upstream Model \"{}\" does not support what this request needs",
                upstream_model.upstream_model_id
            ),
        ));
    }
    Ok(Destination {
        model: None,
        id: upstream_model.id.clone(),
        name: upstream_model.upstream_model_id.clone(),
        paths: vec![AttemptPath {
            route: None,
            upstream_model,
        }],
    })
}

/// `serve`: the Attempts, then the client's answer.
async fn serve<'s>(
    providers: &InferenceProviders,
    snapshot: &'s Snapshot,
    command: &RunInference<'_>,
    client_request: &InferenceRequest,
    destination: &Destination<'s>,
    meter: &mut UsageMeter,
) -> Result<(ChatAnswer, AttemptTarget<'s>), AnswerError> {
    let context = ResponseContext {
        request_id: Uuid::new_v4().simple().to_string(),
        model_name: destination.name.clone(),
        created_at: OffsetDateTime::now_utc(),
    };
    let fingerprint = conversation_fingerprint_of(client_request);
    let sender = ChatAttempts {
        providers,
        snapshot,
        command,
        client_request,
        model: destination.model,
        context,
        prompt_cache_key: prompt_cache_key(
            &command.principal.api_key_id,
            &destination.id,
            &fingerprint,
        ),
    };
    providers
        .attempts
        .answer(destination, meter, &sender, command.client_gone)
        .await
}

/// Writes and sends the Attempts of one chat request (Nest's `prepare`
/// callback and `attempt`).
struct ChatAttempts<'a, 's> {
    providers: &'a InferenceProviders,
    snapshot: &'s Snapshot,
    command: &'a RunInference<'a>,
    client_request: &'a InferenceRequest,
    model: Option<&'s SnapshotModel>,
    context: ResponseContext,
    prompt_cache_key: String,
}

/// An Attempt's request and where it goes.
struct ChatAttemptRequest {
    request: InferenceRequest,
    converter: &'static dyn UpstreamProtocolConverter,
    base_url: String,
    service_tier_value: Option<String>,
}

impl AttemptSender for ChatAttempts<'_, '_> {
    type Request = ChatAttemptRequest;
    type Answer = ChatAnswer;

    fn prepare(
        &self,
        target: &AttemptTarget<'_>,
    ) -> Result<PreparedAttempt<ChatAttemptRequest>, String> {
        let upstream_model = &target.upstream_model;
        let endpoint = endpoint_of(upstream_model, Some(self.command.converter.protocol()));
        let Some((endpoint, converter)) = endpoint.and_then(|endpoint| {
            Some((endpoint, upstream_protocol_converter(&endpoint.protocol)?))
        }) else {
            return Err(format!(
                "The Provider {} has no {} endpoint the gateway can call",
                upstream_model.provider.slug, upstream_model.kind
            ));
        };
        let request = upstream_request_for(
            self.client_request,
            self.model,
            target,
            converter.protocol(),
        )?;
        let sent_service_tier =
            service_tier_sent_to(request.service_tier, upstream_model, converter.protocol());
        Ok(PreparedAttempt {
            upstream_protocol: converter.protocol(),
            request: ChatAttemptRequest {
                request,
                converter,
                base_url: endpoint.base_url.clone(),
                service_tier_value: sent_service_tier
                    .as_ref()
                    .map(|sent| sent.wire_value.clone()),
            },
            sent_service_tier,
        })
    }

    async fn send(
        &self,
        target: &AttemptTarget<'_>,
        prepared: PreparedAttempt<ChatAttemptRequest>,
        provider_account_key: &str,
        meter: &mut UsageMeter,
    ) -> Result<ChatAnswer, AttemptError> {
        let attempt = prepared.request;
        let provider = &target.upstream_model.provider;
        let quirks = provider
            .valid_quirks()
            .map(|quirks| quirks_sent_through(attempt.converter.protocol(), quirks))
            .map_err(|error| AttemptError::Internal(error.to_owned()))?;
        let forwarded_headers = forwarded_client_headers_of(
            quirks
                .forwarded_client_headers
                .as_deref()
                .unwrap_or_default(),
            self.command.headers,
        );
        let call = UpstreamCall {
            converter: attempt.converter,
            request: &attempt.request,
            target: UpstreamTarget {
                base_url: attempt.base_url,
                upstream_model_id: target.upstream_model.upstream_model_id.clone(),
                max_output_tokens: target.upstream_model.max_output_tokens,
                quirks,
                prompt_cache_key: Some(self.prompt_cache_key.clone()),
                service_tier_value: attempt.service_tier_value,
            },
            auth_headers: vec![upstream_auth_headers(
                provider.auth_style,
                provider_account_key,
            )],
            forwarded_headers,
            timeouts: timeouts_of(target),
        };
        if attempt.request.stream.is_some() {
            let upstream = self
                .providers
                .upstream
                .open_stream(call, self.command.client_gone, |sent| {
                    meter.parameters_sent(sent);
                })
                .await?;
            meter.attempt_answered(
                upstream.upstream_status,
                upstream.upstream_request_id.clone(),
            );
            return Ok(ChatAnswer::Stream(Box::new(OpenedStream {
                upstream,
                writer: self
                    .command
                    .converter
                    .start_stream(&attempt.request, &self.context),
            })));
        }
        let completed = self
            .providers
            .upstream
            .complete(call, self.command.client_gone, |sent| {
                meter.parameters_sent(sent)
            })
            .await?;
        meter.attempt_answered(completed.upstream_status, completed.upstream_request_id);
        meter.response_received(&completed.response, self.snapshot);
        meter.attempt_succeeded();
        Ok(ChatAnswer::Response(self.command.converter.write_response(
            &completed.response,
            &attempt.request,
            &self.context,
        )))
    }
}

/// The Attempt's timeouts: the Route's, or the defaults.
fn timeouts_of(target: &AttemptTarget<'_>) -> AttemptTimeouts {
    let route_timeout =
        |timeout_ms: fn(&crate::snapshot::models::snapshot::SnapshotRoute) -> Option<u64>,
         default: Duration| {
            target
                .route
                .and_then(timeout_ms)
                .map_or(default, Duration::from_millis)
        };
    AttemptTimeouts {
        connect: route_timeout(|route| route.connect_timeout_ms, DEFAULT_TIMEOUTS.connect),
        first_token: route_timeout(
            |route| route.first_token_timeout_ms,
            DEFAULT_TIMEOUTS.first_token,
        ),
        total: route_timeout(|route| route.total_timeout_ms, DEFAULT_TIMEOUTS.total),
    }
}

/// `upstreamRequestFor`: the client's request under the effective Parameter
/// Policy of the Model and the Route, with automatic cache breakpoints when
/// the Model asks for them. Fails when the Provider's quirks are invalid.
fn upstream_request_for(
    client_request: &InferenceRequest,
    model: Option<&SnapshotModel>,
    target: &AttemptTarget<'_>,
    upstream_protocol: &str,
) -> Result<InferenceRequest, String> {
    let Some(model) = model else {
        return Ok(client_request.clone());
    };
    let route_override = target
        .route
        .and_then(|route| route.parameter_policy_override.as_ref())
        .map(ParameterPolicy::of);
    let policy = effective_parameter_policy(
        &ParameterPolicy::of(&model.parameter_policy),
        route_override.as_ref(),
    );
    let policed = apply_parameter_policy(client_request, &policy);
    with_cache_breakpoints_for(model, &target.upstream_model, upstream_protocol, policed)
}

/// `withCacheBreakpointsFor`: markers only for an Anthropic Messages endpoint.
fn with_cache_breakpoints_for(
    model: &SnapshotModel,
    upstream_model: &SnapshotUpstreamModel,
    upstream_protocol: &str,
    request: InferenceRequest,
) -> Result<InferenceRequest, String> {
    if !model.has_automatic_cache_breakpoints || upstream_protocol != ANTHROPIC_MESSAGES_PROTOCOL {
        return Ok(request);
    }
    let quirks = upstream_model.provider.valid_quirks()?;
    let marker_limit = quirks
        .cache_marker_limit
        .unwrap_or(DEFAULT_CACHE_MARKER_LIMIT);
    Ok(with_automatic_cache_breakpoints(request, marker_limit))
}

/// `forwardedClientHeadersOf`: the client headers a Provider asks for.
fn forwarded_client_headers_of(names: &[String], headers: &HeaderMap) -> Vec<(String, String)> {
    names
        .iter()
        .filter_map(|name| {
            let value = headers.get(name.as_str())?.to_str().ok()?;
            (!value.is_empty()).then(|| (name.clone(), value.to_owned()))
        })
        .collect()
}
