use serde_json::Value;
use thiserror::Error;

use crate::inference::models::internal_format::{
    InferenceRequest, InferenceResponse, InferenceStreamEvent,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::snapshot::models::snapshot::StoredProviderQuirks;
use crate::usage::models::usage_job::SentParameters;

#[derive(Debug, Error)]
#[error("{0}")]
pub(crate) struct UpstreamProtocolError(pub(crate) String);

#[derive(Debug, Error)]
#[error("{0}")]
pub(crate) struct UpstreamWriteError(pub(crate) String);

#[derive(Clone, Debug)]
pub(crate) struct UpstreamTarget {
    pub(crate) base_url: String,
    pub(crate) upstream_model_id: String,
    pub(crate) quirks: StoredProviderQuirks,
    pub(crate) max_output_tokens: Option<f64>,
    pub(crate) prompt_cache_key: Option<String>,
    pub(crate) service_tier_value: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct UpstreamHttpRequest {
    pub(crate) url: String,
    pub(crate) headers: Vec<(String, String)>,
    pub(crate) body: String,
    pub(crate) sent_parameters: SentParameters,
    pub(crate) is_answered_as_stream: bool,
}

pub(crate) trait UpstreamProtocolConverter: Send + Sync {
    fn protocol(&self) -> &'static str;

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError>;

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError>;

    fn start_stream(&self) -> Box<dyn UpstreamStreamParser>;
}

pub(crate) trait UpstreamStreamParser: Send {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError>;

    fn is_done(&self) -> bool;

    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError>;
}

pub(crate) fn parse_event_json(data: &str, message: &str) -> Result<Value, UpstreamProtocolError> {
    serde_json::from_str(data).map_err(|_| UpstreamProtocolError(message.to_owned()))
}
