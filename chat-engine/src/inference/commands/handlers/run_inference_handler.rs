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
use crate::inference::models::affinity::affinity_owner_of;
use crate::inference::models::attempt_failure::gateway_error_for;
use crate::inference::models::automatic_cache_breakpoints::{
    DEFAULT_CACHE_MARKER_LIMIT, with_automatic_cache_breakpoints,
};
use crate::inference::models::concurrency_slot::SlotWait;
use crate::inference::models::destination::{
    ClientModelTarget, Destination, assert_kind_served_here, client_model_target_of,
};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::{InferenceRequest, TextPart};
use crate::inference::models::parameter_policy::{
    EffortReason, ParameterPolicy, apply_parameter_policy,
};
use crate::inference::models::prompt_cache_key::{conversation_fingerprint_of, prompt_cache_key};
use crate::inference::models::route_selection::{
    AttemptPath, AttemptTarget, can_serve, capable_routes, endpoint_of,
};
use crate::inference::models::service_tier::service_tier_sent_to;
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::protocols::client_protocol_converter::{
    ClientProtocolConverter, ClientStreamWriter, ParseRequestError, ResponseContext,
};
use crate::inference::protocols::converters::{quirks_sent_through, upstream_protocol_converter};
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamProtocolConverter, UpstreamTarget,
};
use crate::inference::providers::attempt_runner::AffinityRequest;
use crate::inference::providers::attempt_runner::{
    AnswerError, AttemptRunner, AttemptSender, FirstAnswer, PreparedAttempt, after_failed_attempt,
};
use crate::inference::providers::caller_limits::CallerLimits;
use crate::inference::providers::concurrency_slots::HeldSlot;
use crate::inference::providers::upstream_client::{
    AttemptError, AttemptTimeouts, DEFAULT_TIMEOUTS, UpstreamCall, UpstreamClient, UpstreamStream,
};
use crate::libs::models::js_json::to_js_json;
use crate::response_cache::models::response_cache_question::{
    AskedRequest, ResponseCacheOutcome, ResponseCacheQuestion, is_lookup_skipped,
    response_cache_question_of,
};
use crate::response_cache::providers::response_cache::ResponseCache;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotModel, SnapshotUpstreamModel};
use crate::upstream::models::provider_account_credential::ProviderAccountCredential;
use crate::upstream::providers::cooldown_store::CooldownStore;
use crate::usage::models::usage_job::{SentParameters, UsageJob};

const CHAT_KIND: &str = "chat";
const ANTHROPIC_MESSAGES_PROTOCOL: &str = "anthropic-messages";

pub(crate) struct InferenceProviders {
    pub(crate) attempts: AttemptRunner,
    pub(crate) upstream: UpstreamClient,
    pub(crate) caller_limits: CallerLimits,
    pub(crate) response_cache: ResponseCache,
}

impl InferenceProviders {
    pub(crate) fn record_chosen_affinity(&self, meter: &mut UsageMeter, job: &UsageJob) {
        if let Some(chosen) = meter.take_chosen_affinity() {
            self.attempts.affinities().record(chosen, job.usage);
        }
    }
}

pub(crate) enum InferenceAnswer<'s> {
    Json {
        json: String,
        response_cache: Option<ResponseCacheOutcome>,
        to_keep: Option<ResponseCacheQuestion>,
    },
    Stream(Box<StreamedAnswer<'s>>),
}

enum ResponseCacheUse {
    Ineligible,
    Eligible {
        question: ResponseCacheQuestion,
        is_lookup_skipped: bool,
    },
}

enum ChatAnswer {
    Response(Value),
    Stream(Box<OpenedStream>),
}

struct OpenedStream {
    upstream: UpstreamStream,
    writer: Box<dyn ClientStreamWriter>,
}

pub(crate) struct StreamedAnswer<'s> {
    upstream: UpstreamStream,
    writer: Box<dyn ClientStreamWriter>,
    target: AttemptTarget<'s>,
    held_slots: Vec<HeldSlot>,
    cooldowns: Arc<CooldownStore>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum RelayEnd {
    Relayed,
    ClientCancelled,
}

pub(crate) struct RunInference<'r> {
    pub(crate) converter: &'static dyn ClientProtocolConverter,
    pub(crate) body: Option<&'r Value>,
    pub(crate) principal: &'r ApiKeyPrincipal,
    pub(crate) headers: &'r HeaderMap,
    pub(crate) client_gone: &'r CancellationToken,
}

pub(crate) async fn execute<'s>(
    providers: &InferenceProviders,
    snapshot: &'s Snapshot,
    command: RunInference<'_>,
    meter: &mut UsageMeter,
) -> Result<InferenceAnswer<'s>, AnswerError> {
    providers
        .caller_limits
        .assert_within_cap_spend_limit(command.principal)
        .await?;
    let client_request =
        command
            .converter
            .parse_request(command.body)
            .map_err(|error| match error {
                ParseRequestError::Refused(error) => AnswerError::Gateway(error),
                ParseRequestError::Crashed(message) => AnswerError::Internal(message.to_owned()),
            })?;
    meter.request_parsed(client_request.stream.is_some());
    meter.tools_defined(client_request.tools.len());
    let destination = resolve_named_model(snapshot, &client_request, command.principal, meter)
        .map_err(AnswerError::Gateway)?;
    let allowance = providers
        .caller_limits
        .admit_for_resolved_model(command.principal, destination.model, meter)
        .await?;
    providers
        .caller_limits
        .assert_within_request_rate(command.principal)
        .await?;
    let cache_use = response_cache_use_of(&command, &client_request, &destination);
    if let ResponseCacheUse::Eligible {
        question,
        is_lookup_skipped: false,
    } = &cache_use
        && let Some(cached) = providers.response_cache.lookup(question).await
    {
        meter.answered_from_response_cache(
            cached.usage,
            cached.finish_reason,
            cached.tool_call_count,
        );
        return Ok(InferenceAnswer::Json {
            json: cached.body,
            response_cache: Some(ResponseCacheOutcome::Hit),
            to_keep: None,
        });
    }
    let mut wait = SlotWait::new(meter.received_instant(), command.client_gone);
    let mut held_slots = providers
        .caller_limits
        .wait_for_slots(command.principal, allowance, &mut wait, meter)
        .await?;
    let first = serve(
        providers,
        snapshot,
        &command,
        &client_request,
        &destination,
        meter,
        &mut wait,
    )
    .await?;
    let FirstAnswer {
        answer,
        target,
        provider_account_slot,
    } = first;
    let opened = match answer {
        ChatAnswer::Stream(opened) => opened,
        ChatAnswer::Response(body) => {
            let (response_cache, to_keep) = match cache_use {
                ResponseCacheUse::Ineligible => (None, None),
                ResponseCacheUse::Eligible {
                    question,
                    is_lookup_skipped,
                } => {
                    let outcome = if is_lookup_skipped {
                        ResponseCacheOutcome::Bypass
                    } else {
                        ResponseCacheOutcome::Miss
                    };
                    (Some(outcome), Some(question))
                }
            };
            return Ok(InferenceAnswer::Json {
                json: to_js_json(&body),
                response_cache,
                to_keep,
            });
        }
    };
    let OpenedStream { upstream, writer } = *opened;
    held_slots.push(provider_account_slot);
    Ok(InferenceAnswer::Stream(Box::new(StreamedAnswer {
        upstream,
        writer,
        target,
        held_slots,
        cooldowns: providers.attempts.cooldowns(),
    })))
}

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
        held_slots: _held_until_relayed,
        cooldowns,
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
                after_failed_attempt(&cooldowns, &failure, &target, meter).await;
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

fn response_cache_use_of(
    command: &RunInference<'_>,
    request: &InferenceRequest,
    destination: &Destination<'_>,
) -> ResponseCacheUse {
    if !command.principal.has_response_cache || request.stream.is_some() {
        return ResponseCacheUse::Ineligible;
    }
    let policed = destination.model.map(|model| {
        with_persona(
            apply_parameter_policy(request, &ParameterPolicy::of(&model.parameter_policy)),
            destination.persona,
        )
    });
    let question = response_cache_question_of(&AskedRequest {
        client_protocol: command.converter.protocol(),
        api_key_id: &command.principal.api_key_id,
        model_id: &destination.id,
        model_name: &destination.name,
        parsed: request,
        policed: policed.as_ref().unwrap_or(request),
    });
    ResponseCacheUse::Eligible {
        question,
        is_lookup_skipped: is_lookup_skipped(command.headers),
    }
}

fn resolve_named_model<'s>(
    snapshot: &'s Snapshot,
    request: &InferenceRequest,
    principal: &ApiKeyPrincipal,
    meter: &mut UsageMeter,
) -> Result<Destination<'s>, GatewayError> {
    meter.model_requested(&request.model);
    let model = match client_model_target_of(snapshot, &request.model, principal)? {
        ClientModelTarget::UpstreamModel(upstream_model) => {
            return resolve_upstream_model(upstream_model, request, principal);
        }
        ClientModelTarget::Model(model) => model,
    };
    meter.model_resolved(&model.id, &model.name);
    assert_kind_served_here(&format!("Model \"{}\"", model.name), &model.kind, CHAT_KIND)?;
    let policy = ParameterPolicy::of(&model.parameter_policy);
    let policed = apply_parameter_policy(request, &policy);
    let mut paths = capable_routes(model, &policed);
    if paths.is_empty() {
        return Err(GatewayError::client(
            GatewayErrorCode::NoCapableRoute,
            format!(
                "No Route of the Model \"{}\" supports what this request needs",
                model.name
            ),
        ));
    }
    paths.retain(|path| {
        let Some(support) = &path.upstream_model.reasoning else {
            return true;
        };
        policy
            .for_route(path.route)
            .resolve_effort(request.reasoning, Some(support))
            .is_some()
    });
    if paths.is_empty() {
        return Err(GatewayError::client(
            GatewayErrorCode::NoCapableRoute,
            format!(
                "No Route of the Model \"{}\" supports a reasoning effort within the configured Cap",
                model.name
            ),
        ));
    }
    Ok(Destination {
        model: Some(model),
        persona: model
            .persona_prefixes
            .get(&request.model)
            .map_or(&[], Vec::as_slice),
        id: model.id.clone(),
        name: model.name.clone(),
        paths,
    })
}

fn resolve_upstream_model<'s>(
    upstream_model: Arc<SnapshotUpstreamModel>,
    request: &InferenceRequest,
    principal: &ApiKeyPrincipal,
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
        persona: &[],
        id: upstream_model.id.clone(),
        name: upstream_model.upstream_model_id.clone(),
        paths: vec![AttemptPath {
            route: None,
            upstream_model,
            owner_user_id: principal.user_id.clone(),
        }],
    })
}

async fn serve<'s>(
    providers: &InferenceProviders,
    snapshot: &'s Snapshot,
    command: &RunInference<'_>,
    client_request: &InferenceRequest,
    destination: &Destination<'s>,
    meter: &mut UsageMeter,
    wait: &mut SlotWait<'_>,
) -> Result<FirstAnswer<'s, ChatAnswer>, AnswerError> {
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
        destination,
        context,
        prompt_cache_key: prompt_cache_key(
            &command.principal.api_key_id,
            &destination.id,
            &fingerprint,
        ),
    };
    providers
        .attempts
        .answer(
            destination,
            &AffinityRequest {
                owner: affinity_owner_of(command.principal),
                conversation_fingerprint: &fingerprint,
            },
            meter,
            &sender,
            wait,
        )
        .await
}

struct ChatAttempts<'a, 's> {
    providers: &'a InferenceProviders,
    snapshot: &'s Snapshot,
    command: &'a RunInference<'a>,
    client_request: &'a InferenceRequest,
    destination: &'a Destination<'s>,
    context: ResponseContext,
    prompt_cache_key: String,
}

struct ChatAttemptRequest {
    request: InferenceRequest,
    effort_reason: Option<EffortReason>,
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
        let (request, effort_reason) = upstream_request_for(
            self.client_request,
            self.destination,
            target,
            converter.protocol(),
        )?;
        let sent_service_tier =
            service_tier_sent_to(request.service_tier, upstream_model, converter.protocol());
        Ok(PreparedAttempt {
            upstream_protocol: converter.protocol(),
            request: ChatAttemptRequest {
                request,
                effort_reason,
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
        prepared: &PreparedAttempt<ChatAttemptRequest>,
        credential: &ProviderAccountCredential,
        meter: &mut UsageMeter,
    ) -> Result<ChatAnswer, AttemptError> {
        let attempt = &prepared.request;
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
            provider_slug: &provider.slug,
            converter: attempt.converter,
            request: &attempt.request,
            target: UpstreamTarget {
                base_url: attempt.base_url.clone(),
                upstream_model_id: target.upstream_model.upstream_model_id.clone(),
                max_output_tokens: target.upstream_model.max_output_tokens,
                quirks,
                prompt_cache_key: Some(self.prompt_cache_key.clone()),
                service_tier_value: attempt.service_tier_value.clone(),
            },
            auth_headers: credential.auth_headers(provider.auth_style, &self.prompt_cache_key),
            forwarded_headers,
            timeouts: timeouts_of(target),
            allows_private_upstreams: self.snapshot.allows_private_upstreams,
            identifies_gateway_upstream: self.snapshot.identifies_gateway_upstream,
        };
        let requested = self
            .client_request
            .reasoning
            .and_then(|reasoning| reasoning.effort);
        let record_parameters = |mut sent: SentParameters| {
            sent.requested_reasoning_effort = requested;
            sent.reasoning_effort_reason = attempt.effort_reason.or_else(|| {
                (requested != sent.reasoning_effort).then_some(EffortReason::ProviderTranslation)
            });
            meter.parameters_sent(sent);
        };
        if attempt.request.stream.is_some() {
            let upstream = self
                .providers
                .upstream
                .open_stream(call, self.command.client_gone, record_parameters)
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
            .complete(call, self.command.client_gone, record_parameters)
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

fn timeouts_of(target: &AttemptTarget<'_>) -> AttemptTimeouts {
    let (connect, first_token, total) = if let Some(route) = target.route {
        (
            route.connect_timeout_ms,
            route.first_token_timeout_ms,
            route.total_timeout_ms,
        )
    } else {
        let model = &target.upstream_model;
        (
            model.connect_timeout_ms,
            model.first_token_timeout_ms,
            model.total_timeout_ms,
        )
    };
    AttemptTimeouts {
        connect: connect.map_or(DEFAULT_TIMEOUTS.connect, Duration::from_millis),
        first_token: first_token.map_or(DEFAULT_TIMEOUTS.first_token, Duration::from_millis),
        total: total.map_or(DEFAULT_TIMEOUTS.total, Duration::from_millis),
    }
}

fn with_persona(mut request: InferenceRequest, persona: &[String]) -> InferenceRequest {
    request
        .system
        .splice(0..0, persona.iter().cloned().map(TextPart::new));
    request
}

fn upstream_request_for(
    client_request: &InferenceRequest,
    destination: &Destination<'_>,
    target: &AttemptTarget<'_>,
    upstream_protocol: &str,
) -> Result<(InferenceRequest, Option<EffortReason>), String> {
    let model = destination.model;
    let policy = model.map_or_else(ParameterPolicy::default, |model| {
        ParameterPolicy::of(&model.parameter_policy).for_route(target.route)
    });
    let resolved = policy
        .resolve_effort(
            client_request.reasoning,
            target.upstream_model.reasoning.as_ref(),
        )
        .ok_or("No supported reasoning effort within the configured Cap")?;
    let mut request = with_persona(
        apply_parameter_policy(client_request, &policy),
        destination.persona,
    );
    if let Some(reasoning) = &mut request.reasoning {
        reasoning.effort = resolved.effort;
        if reasoning.effort.is_none() && reasoning.budget_tokens.is_none() {
            request.reasoning = None;
        }
    }
    if let Some(model) = model {
        request =
            with_cache_breakpoints_for(model, &target.upstream_model, upstream_protocol, request)?;
    }
    Ok((request, resolved.reason))
}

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

fn forwarded_client_headers_of(names: &[String], headers: &HeaderMap) -> Vec<(String, String)> {
    names
        .iter()
        .filter_map(|name| {
            let value = headers.get(name.as_str())?.to_str().ok()?;
            (!value.is_empty()).then(|| (name.clone(), value.to_owned()))
        })
        .collect()
}
