//! Collects what one request did and turns it into its Usage Log payload, the
//! counterpart of `src/inference/models/usage-meter.ts`. Pricing Windows join
//! with their ticket.

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::error_captures::models::captured_content::{
    captured_body, captured_headers, captured_request_body, captured_request_headers,
};
use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, UpstreamFailureResponse,
};
use crate::inference::models::gateway_error::{ErrorOrigin, GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::{
    AssistantContentPart, InferenceResponse, InferenceStreamEvent, ServiceTier, StopReason,
    TokenUsage, UsageReport,
};
use crate::inference::models::route_selection::AttemptTarget;
use crate::inference::models::service_tier::{SentServiceTier, service_tier_of_wire_value};
use crate::inference::providers::affinity_store::ChosenAffinity;
use crate::libs::models::client_connection::RequestSender;
use crate::libs::models::iso_date::iso_string_of;
use crate::libs::models::js_json::to_js_json;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotUpstreamModel, UpstreamModelPrices};
use crate::upstream::models::provider_account_event::ProviderAccountEvent;
use crate::usage::models::usage_job::{
    AttemptRecord, CapturedMessage, CapturedRequest, ErrorCaptureRecord, FailedAttemptCapture,
    FinishReason, RecordedAttemptFailure, SentParameters, ServedBy, ServingTarget, UsageCaller,
    UsageJob,
};

const FIRST_ERROR_STATUS: u16 = 400;
const MS_PER_SECOND: f64 = 1000.0;

struct OpenAttempt {
    target: ServingTarget,
    upstream_model: Arc<SnapshotUpstreamModel>,
    upstream_protocol: &'static str,
    sent_service_tier: Option<SentServiceTier>,
    started_at: OffsetDateTime,
    started: Instant,
    answered_status: Option<u16>,
    upstream_request_id: Option<String>,
}

struct ClientRequest {
    headers: Vec<(String, String)>,
    body: Option<Value>,
    captures_prompts: bool,
}

struct FailedAttempt {
    capture_id: String,
    attempt_index: usize,
    upstream_response: Option<UpstreamFailureResponse>,
}

pub(crate) struct UsageMeter {
    usage_log_id: String,
    received_at: OffsetDateTime,
    received: Instant,
    caller: UsageCaller,
    client_protocol: &'static str,
    request_bytes: u64,
    sender: RequestSender,
    is_streamed: bool,
    model_id: Option<String>,
    model_name: Option<String>,
    requested_model_name: Option<String>,
    error_code: Option<GatewayErrorCode>,
    error_origin: Option<ErrorOrigin>,
    attempts: Vec<AttemptRecord>,
    open_attempt: Option<OpenAttempt>,
    served_by: Option<ServedBy>,
    usage: Option<TokenUsage>,
    finish_reason: Option<FinishReason>,
    sent_parameters: Option<SentParameters>,
    tool_count: usize,
    tool_call_count: usize,
    time_to_first_token_ms: Option<u64>,
    is_reasoning_streamed: bool,
    response_bytes: u64,
    client_request: Option<ClientRequest>,
    failed_attempts: Vec<FailedAttempt>,
    credential_secrets: Vec<String>,
    slot_wait: Duration,
    is_served_from_response_cache: bool,
    provider_account_events: Vec<ProviderAccountEvent>,
    /// `whenFinished`'s one listener: the Affinity to write with the Usage
    /// Log's token counts.
    chosen_affinity: Option<ChosenAffinity>,
}

impl UsageMeter {
    pub(crate) fn new(
        caller: UsageCaller,
        client_protocol: &'static str,
        request_bytes: u64,
        sender: RequestSender,
    ) -> Self {
        Self {
            usage_log_id: Uuid::new_v4().to_string(),
            received_at: OffsetDateTime::now_utc(),
            received: Instant::now(),
            caller,
            client_protocol,
            request_bytes,
            sender,
            is_streamed: false,
            model_id: None,
            model_name: None,
            requested_model_name: None,
            error_code: None,
            error_origin: None,
            attempts: Vec::new(),
            open_attempt: None,
            served_by: None,
            usage: None,
            finish_reason: None,
            sent_parameters: None,
            tool_count: 0,
            tool_call_count: 0,
            time_to_first_token_ms: None,
            is_reasoning_streamed: false,
            response_bytes: 0,
            client_request: None,
            failed_attempts: Vec::new(),
            credential_secrets: Vec::new(),
            slot_wait: Duration::ZERO,
            is_served_from_response_cache: false,
            provider_account_events: Vec::new(),
            chosen_affinity: None,
        }
    }

    /// The Affinity the answer leaves, written once the request finishes.
    pub(crate) fn affinity_chosen(&mut self, chosen: ChosenAffinity) {
        self.chosen_affinity = Some(chosen);
    }

    pub(crate) fn take_chosen_affinity(&mut self) -> Option<ChosenAffinity> {
        self.chosen_affinity.take()
    }

    /// When the request arrived: where its Concurrency Limit wait budget starts.
    pub(crate) fn received_instant(&self) -> Instant {
        self.received
    }

    /// `waitingRequester`: who waits, as a Waiting Request descriptor names it.
    pub(crate) fn waiting_requester(&self) -> Map<String, Value> {
        let caller = match &self.caller {
            UsageCaller::ApiKey {
                api_key_id,
                customer,
                ..
            } => json!({
                "kind": "api-key",
                "apiKeyId": api_key_id,
                "customer": customer.as_ref().map(|customer| json!({
                    "integrationId": customer.integration_id,
                    "customerId": customer.customer_id,
                })),
            }),
            UsageCaller::Unidentified => json!({ "kind": "unidentified" }),
        };
        let mut requester = Map::new();
        requester.insert("caller".to_owned(), caller);
        requester.insert(
            "requestedModelName".to_owned(),
            json!(self.requested_model_name),
        );
        requester.insert("isStreamed".to_owned(), json!(self.is_streamed));
        requester.insert("clientIp".to_owned(), json!(self.sender.client_ip));
        requester.insert("userAgent".to_owned(), json!(self.sender.user_agent));
        requester
    }

    pub(crate) fn slot_waited(&mut self, duration: Duration) {
        self.slot_wait += duration;
    }

    /// `answeredFromResponseCache`.
    pub(crate) fn answered_from_response_cache(
        &mut self,
        usage: Option<TokenUsage>,
        finish_reason: FinishReason,
        tool_call_count: usize,
    ) {
        self.is_served_from_response_cache = true;
        self.usage = usage;
        self.finish_reason = Some(finish_reason);
        self.tool_call_count = tool_call_count;
    }

    pub(crate) fn request_received(
        &mut self,
        headers: Vec<(String, String)>,
        body: Option<Value>,
        captures_prompts: bool,
    ) {
        self.client_request = Some(ClientRequest {
            headers,
            body,
            captures_prompts,
        });
    }

    pub(crate) fn request_parsed(&mut self, is_streamed: bool) {
        self.is_streamed = is_streamed;
    }

    pub(crate) fn tools_defined(&mut self, tool_count: usize) {
        self.tool_count = tool_count;
    }

    pub(crate) fn model_requested(&mut self, requested_model_name: &str) {
        self.requested_model_name = Some(requested_model_name.to_owned());
    }

    pub(crate) fn model_resolved(&mut self, model_id: &str, model_name: &str) {
        self.model_id = Some(model_id.to_owned());
        self.model_name = Some(model_name.to_owned());
    }

    pub(crate) fn attempt_started(
        &mut self,
        target: &AttemptTarget<'_>,
        upstream_protocol: &'static str,
        sent_service_tier: Option<SentServiceTier>,
    ) {
        self.open_attempt = Some(OpenAttempt {
            target: serving_target_of(target),
            upstream_model: Arc::clone(&target.upstream_model),
            upstream_protocol,
            sent_service_tier,
            started_at: OffsetDateTime::now_utc(),
            started: Instant::now(),
            answered_status: None,
            upstream_request_id: None,
        });
    }

    /// `attemptSkippedAsExhausted`: an Attempt not sent because its Provider
    /// Account was resting as Exhausted.
    pub(crate) fn attempt_skipped_as_exhausted(&mut self, target: &AttemptTarget<'_>) {
        self.attempts.push(AttemptRecord {
            started_at: iso_string_of(OffsetDateTime::now_utc()),
            target: serving_target_of(target),
            upstream_protocol: None,
            upstream_status: None,
            failure_reason: Some(RecordedAttemptFailure::Failed(
                AttemptFailureReason::Exhausted,
            )),
            duration_ms: 0,
            upstream_request_id: None,
        });
    }

    /// A failed Attempt's change to its Provider Account, appended once the
    /// client has its response.
    pub(crate) fn provider_account_changed(&mut self, event: ProviderAccountEvent) {
        self.provider_account_events.push(event);
    }

    /// The changes not yet handed over, for a request that leaves no Usage Log.
    pub(crate) fn take_provider_account_events(&mut self) -> Vec<ProviderAccountEvent> {
        std::mem::take(&mut self.provider_account_events)
    }

    pub(crate) fn credential_used(&mut self, secret: &str) {
        self.credential_secrets.push(secret.to_owned());
    }

    pub(crate) fn attempt_answered(
        &mut self,
        upstream_status: u16,
        upstream_request_id: Option<String>,
    ) {
        let Some(open) = self.open_attempt.as_mut() else {
            return;
        };
        open.answered_status = Some(upstream_status);
        open.upstream_request_id = upstream_request_id;
        let service_tier = open.sent_service_tier.as_ref().map(|sent| sent.tier);
        self.served_by = Some(ServedBy {
            target: open.target.clone(),
            served_model_name: None,
            upstream_protocol: open.upstream_protocol.to_owned(),
            service_tier: service_tier.map(ServiceTier::as_str),
            prices: prices_for_request(&open.upstream_model, service_tier),
            pricing_window_name: None,
            unit_prices: open.upstream_model.unit_prices.clone(),
        });
    }

    pub(crate) fn parameters_sent(&mut self, sent_parameters: SentParameters) {
        self.sent_parameters = Some(sent_parameters);
    }

    pub(crate) fn response_received(&mut self, response: &InferenceResponse, snapshot: &Snapshot) {
        self.usage_reported(
            &UsageReport {
                usage: response.usage,
                served_tier_value: response.served_tier_value.clone(),
                served_model_name: response.served_model_name.clone(),
            },
            snapshot,
        );
        self.finish_reason = Some(finish_reason_of(response.stop_reason));
        self.tool_call_count = response
            .content
            .iter()
            .filter(|part| matches!(part, AssistantContentPart::ToolCall(_)))
            .count();
    }

    /// `streamEventRelayed`: what a relayed event says about the answer.
    pub(crate) fn stream_event_relayed(
        &mut self,
        event: &InferenceStreamEvent,
        snapshot: &Snapshot,
    ) {
        match event {
            InferenceStreamEvent::TextDelta { .. } | InferenceStreamEvent::ToolCallDelta { .. } => {
                self.output_started();
            }
            InferenceStreamEvent::ReasoningDelta { .. } => {
                self.output_started();
                self.is_reasoning_streamed = true;
            }
            InferenceStreamEvent::ToolCallStart { .. } => {
                self.output_started();
                self.tool_call_count += 1;
            }
            InferenceStreamEvent::Finish { stop_reason } => {
                self.finish_reason = Some(finish_reason_of(*stop_reason));
            }
            InferenceStreamEvent::Usage(report) => self.usage_reported(report, snapshot),
            InferenceStreamEvent::ReasoningSignature { .. } => {}
        }
    }

    fn output_started(&mut self) {
        self.time_to_first_token_ms
            .get_or_insert_with(|| elapsed_ms(self.received));
    }

    fn usage_reported(&mut self, response: &UsageReport, snapshot: &Snapshot) {
        self.usage = Some(response.usage);
        let (Some(served_by), Some(open)) = (self.served_by.as_mut(), self.open_attempt.as_ref())
        else {
            return;
        };
        let service_tier = match &response.served_tier_value {
            None => served_by.service_tier.and_then(ServiceTier::of),
            Some(reported) => service_tier_of_wire_value(
                reported,
                &open.upstream_model.provider.service_tier_values,
            ),
        };
        let served_model = response
            .served_model_name
            .clone()
            .or_else(|| served_by.served_model_name.clone());
        let priced =
            priced_upstream_model_of(snapshot, &open.upstream_model, served_model.as_deref());
        served_by.served_model_name = served_model;
        served_by.service_tier = service_tier.map(ServiceTier::as_str);
        served_by.prices = prices_for_request(&priced, service_tier);
    }

    pub(crate) fn attempt_failed(&mut self, failure: &AttemptFailedError) {
        let Some(open) = self.open_attempt.as_mut() else {
            return;
        };
        self.failed_attempts.push(FailedAttempt {
            capture_id: Uuid::new_v4().to_string(),
            attempt_index: self.attempts.len(),
            upstream_response: failure.upstream_response.clone(),
        });
        if let Some(upstream_request_id) = failure.upstream_request_id() {
            open.upstream_request_id = Some(upstream_request_id);
        }
        self.close_attempt(
            Some(RecordedAttemptFailure::Failed(failure.reason)),
            failure.upstream_status,
        );
    }

    /// `attemptInterrupted`: the stream broke off with an error the gateway
    /// answers itself.
    pub(crate) fn attempt_interrupted(&mut self) {
        self.close_attempt(
            Some(RecordedAttemptFailure::Failed(
                AttemptFailureReason::StreamInterrupted,
            )),
            None,
        );
    }

    pub(crate) fn attempt_succeeded(&mut self) {
        self.close_attempt(None, None);
    }

    pub(crate) fn failed_with(&mut self, error: &GatewayError) {
        self.error_code = Some(error.code);
        self.error_origin = Some(error.origin);
    }

    pub(crate) fn failed_in_gateway(&mut self) {
        self.error_origin = Some(ErrorOrigin::Gateway);
    }

    /// `finishWithError`: the error's status, and the size of its envelope.
    pub(crate) fn finish_with_error(&mut self, error: &GatewayError, envelope: &Value) -> UsageJob {
        self.failed_with(error);
        self.response_written(to_js_json(envelope).len());
        self.finish(error.status(), false)
    }

    pub(crate) fn response_written(&mut self, byte_length: usize) {
        self.response_bytes += byte_length as u64;
    }

    pub(crate) fn finish(&mut self, http_status: u16, is_cancelled: bool) -> UsageJob {
        if self.open_attempt.is_some() {
            self.close_attempt(
                is_cancelled.then_some(RecordedAttemptFailure::Cancelled),
                None,
            );
        }
        let has_succeeded =
            !is_cancelled && self.error_code.is_none() && http_status < FIRST_ERROR_STATUS;
        UsageJob {
            usage_log_id: self.usage_log_id.clone(),
            received_at: iso_string_of(self.received_at),
            caller: self.caller.clone(),
            model_id: self.model_id.clone(),
            model_name: self.model_name.clone(),
            requested_model_name: self.requested_model_name.clone(),
            client_protocol: self.client_protocol,
            is_streamed: self.is_streamed,
            http_status,
            error_code: self.error_code,
            error_origin: if is_cancelled {
                None
            } else {
                self.error_origin
            },
            user_agent: self.sender.user_agent.clone(),
            client_ip: self.sender.client_ip.clone(),
            served_by: self.served_by.clone(),
            usage: self.usage,
            units: None,
            request_bytes: self.request_bytes,
            response_bytes: self.response_bytes,
            time_to_first_token_ms: self.time_to_first_token_ms,
            is_reasoning_streamed: self.is_reasoning_streamed,
            finish_reason: if has_succeeded {
                self.finish_reason
            } else {
                None
            },
            sent_parameters: self.sent_parameters,
            tool_count: self.tool_count,
            tool_call_count: self.tool_call_count,
            duration_ms: elapsed_ms(self.received),
            slot_wait_ms: rounded_ms(self.slot_wait),
            is_cancelled,
            is_served_from_response_cache: self.is_served_from_response_cache,
            attempts: self.attempts.clone(),
            error_capture: self.error_capture_of(http_status, is_cancelled),
            provider_account_events: std::mem::take(&mut self.provider_account_events),
        }
    }

    fn error_capture_of(&self, http_status: u16, is_cancelled: bool) -> Option<ErrorCaptureRecord> {
        let has_failed = http_status >= FIRST_ERROR_STATUS || self.error_code.is_some();
        let client_request = self.client_request.as_ref()?;
        if self.failed_attempts.is_empty() && (!has_failed || is_cancelled) {
            return None;
        }
        let secrets = &self.credential_secrets;
        Some(ErrorCaptureRecord {
            request_capture_id: Uuid::new_v4().to_string(),
            request: CapturedRequest {
                headers: captured_request_headers(&client_request.headers, secrets),
                body: captured_body(
                    &captured_request_body(
                        client_request.body.as_ref(),
                        client_request.captures_prompts,
                    ),
                    secrets,
                ),
            },
            failed_attempts: self
                .failed_attempts
                .iter()
                .map(|failed| FailedAttemptCapture {
                    capture_id: failed.capture_id.clone(),
                    attempt_index: failed.attempt_index,
                    upstream_response: failed.upstream_response.as_ref().map(|response| {
                        CapturedMessage {
                            headers: captured_headers(&response.headers, secrets),
                            body: captured_body(&response.body, secrets),
                        }
                    }),
                })
                .collect(),
        })
    }

    fn close_attempt(
        &mut self,
        failure_reason: Option<RecordedAttemptFailure>,
        failure_status: Option<u16>,
    ) {
        let Some(open) = self.open_attempt.take() else {
            return;
        };
        self.attempts.push(AttemptRecord {
            started_at: iso_string_of(open.started_at),
            target: open.target,
            upstream_protocol: Some(open.upstream_protocol.to_owned()),
            upstream_status: failure_status.or(open.answered_status),
            failure_reason,
            duration_ms: elapsed_ms(open.started),
            upstream_request_id: open.upstream_request_id,
        });
    }
}

fn serving_target_of(target: &AttemptTarget<'_>) -> ServingTarget {
    ServingTarget {
        route_id: target.route.map(|route| route.id.clone()),
        upstream_model_id: target.upstream_model.id.clone(),
        upstream_model_name: target.upstream_model.upstream_model_id.clone(),
        provider_slug: target.upstream_model.provider.slug.clone(),
        provider_name: target.upstream_model.provider.name.clone(),
        provider_account_id: target.provider_account().id.clone(),
        provider_account_name: target.provider_account().name.clone(),
    }
}

/// `FINISH_REASONS` of a Usage Log.
fn finish_reason_of(stop_reason: StopReason) -> FinishReason {
    match stop_reason {
        StopReason::End | StopReason::StopSequence => FinishReason::Stop,
        StopReason::MaxTokens => FinishReason::Length,
        StopReason::ToolCalls => FinishReason::ToolCalls,
        StopReason::ContentFilter => FinishReason::ContentFilter,
        StopReason::Other => FinishReason::Other,
    }
}

/// `pricesForRequest`: a served tier's prices over the standard ones. Pricing
/// Windows (`doWindowPricesApplyAt`) are not applied yet.
fn prices_for_request(
    upstream_model: &SnapshotUpstreamModel,
    tier: Option<ServiceTier>,
) -> UpstreamModelPrices {
    let mut prices = upstream_model.prices;
    let Some(tier_prices) = tier
        .and_then(|tier| upstream_model.tier_prices.get(tier.as_str()))
        .and_then(Value::as_object)
    else {
        return prices;
    };
    let price = |name: &str, standard: Option<f64>| match tier_prices.get(name) {
        Some(value) => value.as_f64(),
        None => standard,
    };
    prices.input_price = price("inputPrice", prices.input_price);
    prices.output_price = price("outputPrice", prices.output_price);
    prices.cache_read_price = price("cacheReadPrice", prices.cache_read_price);
    prices.cache_write_price = price("cacheWritePrice", prices.cache_write_price);
    prices
}

/// `pricedUpstreamModelOf`: the Upstream Model of the model the upstream says
/// it served, when it is another one of the same Provider.
fn priced_upstream_model_of(
    snapshot: &Snapshot,
    routed: &Arc<SnapshotUpstreamModel>,
    served_model_name: Option<&str>,
) -> Arc<SnapshotUpstreamModel> {
    let Some(served_model_name) =
        served_model_name.filter(|name| *name != routed.upstream_model_id)
    else {
        return Arc::clone(routed);
    };
    snapshot
        .upstream_models_by_provider_slug
        .get(&routed.provider.slug)
        .and_then(|models| models.get(served_model_name))
        .map_or_else(|| Arc::clone(routed), Arc::clone)
}

/// Whole milliseconds since `since`, rounded as `Math.round` rounds.
fn elapsed_ms(since: Instant) -> u64 {
    rounded_ms(since.elapsed())
}

fn rounded_ms(duration: Duration) -> u64 {
    let milliseconds = (duration.as_secs_f64() * MS_PER_SECOND).round();
    // A duration is never negative, and a request never lasts 2^53 ms.
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "a rounded, non-negative duration"
    )]
    let whole = milliseconds as u64;
    whole
}
