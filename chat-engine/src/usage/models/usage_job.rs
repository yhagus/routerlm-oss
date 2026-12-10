use std::collections::BTreeMap;

use serde::Serialize;
use serde_json::Value;

use crate::inference::models::attempt_failure::AttemptFailureReason;
use crate::inference::models::gateway_error::{ErrorOrigin, GatewayErrorCode};
use crate::inference::models::internal_format::{ReasoningEffort, TokenUsage};
use crate::snapshot::models::snapshot::{SpendLimitMode, UpstreamModelPrices};
use crate::upstream::models::provider_account_event::ProviderAccountEvent;

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SentParameters {
    pub(crate) max_output_tokens: Option<f64>,
    #[serde(serialize_with = "serialize_effort")]
    pub(crate) reasoning_effort: Option<ReasoningEffort>,
    pub(crate) thinking_budget_tokens: Option<f64>,
}

fn serialize_effort<S: serde::Serializer>(
    effort: &Option<ReasoningEffort>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match effort {
        Some(effort) => serializer.serialize_str(effort.as_str()),
        None => serializer.serialize_none(),
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub(crate) enum UsageCaller {
    ApiKey {
        api_key_id: String,
        api_key_name: String,
        spend_limit_mode: SpendLimitMode,
        customer: Option<UsageCustomer>,
        model_allowance: Option<UsageModelAllowance>,
    },
    Unidentified,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageModelAllowance {
    pub(crate) id: String,
    pub(crate) label: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageCustomer {
    pub(crate) integration_id: String,
    pub(crate) integration_name: String,
    pub(crate) customer_id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServingTarget {
    pub(crate) route_id: Option<String>,
    pub(crate) upstream_model_id: String,
    pub(crate) upstream_model_name: String,
    pub(crate) provider_slug: String,
    pub(crate) provider_name: String,
    pub(crate) provider_account_id: String,
    pub(crate) provider_account_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServedBy {
    #[serde(flatten)]
    pub(crate) target: ServingTarget,
    pub(crate) served_model_name: Option<String>,
    pub(crate) upstream_protocol: String,
    pub(crate) service_tier: Option<&'static str>,
    pub(crate) prices: UpstreamModelPrices,
    pub(crate) pricing_window_name: Option<String>,
    pub(crate) unit_prices: Value,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RecordedAttemptFailure {
    Cancelled,
    #[serde(untagged)]
    Failed(AttemptFailureReason),
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AttemptRecord {
    pub(crate) started_at: String,
    #[serde(flatten)]
    pub(crate) target: ServingTarget,
    pub(crate) upstream_protocol: Option<String>,
    pub(crate) upstream_status: Option<u16>,
    pub(crate) failure_reason: Option<RecordedAttemptFailure>,
    pub(crate) duration_ms: u64,
    pub(crate) upstream_request_id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct CapturedMessage {
    pub(crate) headers: BTreeMap<String, String>,
    pub(crate) body: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FailedAttemptCapture {
    pub(crate) capture_id: String,
    pub(crate) attempt_index: usize,
    pub(crate) upstream_response: Option<CapturedMessage>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ErrorCaptureRecord {
    pub(crate) request_capture_id: String,
    pub(crate) request: CapturedRequest,
    pub(crate) failed_attempts: Vec<FailedAttemptCapture>,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct CapturedRequest {
    pub(crate) headers: serde_json::Map<String, Value>,
    pub(crate) body: String,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FinishReason {
    Stop,
    Length,
    ToolCalls,
    ContentFilter,
    Other,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageJob {
    pub(crate) usage_log_id: String,
    pub(crate) received_at: String,
    pub(crate) caller: UsageCaller,
    pub(crate) model_id: Option<String>,
    pub(crate) model_name: Option<String>,
    pub(crate) requested_model_name: Option<String>,
    pub(crate) client_protocol: &'static str,
    pub(crate) is_streamed: bool,
    pub(crate) http_status: u16,
    pub(crate) error_code: Option<GatewayErrorCode>,
    pub(crate) error_origin: Option<ErrorOrigin>,
    pub(crate) user_agent: Option<String>,
    pub(crate) client_ip: Option<String>,
    pub(crate) served_by: Option<ServedBy>,
    pub(crate) usage: Option<TokenUsage>,
    pub(crate) units: Option<Value>,
    pub(crate) request_bytes: u64,
    pub(crate) response_bytes: u64,
    pub(crate) time_to_first_token_ms: Option<u64>,
    pub(crate) is_reasoning_streamed: bool,
    pub(crate) finish_reason: Option<FinishReason>,
    pub(crate) sent_parameters: Option<SentParameters>,
    pub(crate) tool_count: usize,
    pub(crate) tool_call_count: usize,
    pub(crate) duration_ms: u64,
    pub(crate) slot_wait_ms: u64,
    pub(crate) is_cancelled: bool,
    pub(crate) is_served_from_response_cache: bool,
    pub(crate) attempts: Vec<AttemptRecord>,
    pub(crate) error_capture: Option<ErrorCaptureRecord>,
    #[serde(skip)]
    pub(crate) provider_account_events: Vec<ProviderAccountEvent>,
}
