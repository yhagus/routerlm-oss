//! What an upstream Protocol converter does, the counterpart of
//! `src/inference/protocols/upstream-protocol-converter.ts`: writes the
//! internal request as that Protocol's HTTP request, byte-stable (ADR 0043),
//! and reads its answer back, whole or as a stream of server-sent events.

use serde_json::Value;
use thiserror::Error;

use crate::inference::models::internal_format::{
    InferenceRequest, InferenceResponse, InferenceStreamEvent,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::snapshot::models::snapshot::StoredProviderQuirks;
use crate::usage::models::usage_job::SentParameters;

/// An upstream answer the converter cannot read (`UpstreamProtocolError`): a
/// server error, or a broken stream once the stream has started.
#[derive(Debug, Error)]
#[error("{0}")]
pub(crate) struct UpstreamProtocolError(pub(crate) String);

/// A request the converter cannot write. Nest throws it from `writeRequest`,
/// inside the Attempt, so the Attempt fails as a connection error.
#[derive(Debug, Error)]
#[error("{0}")]
pub(crate) struct UpstreamWriteError(pub(crate) String);

/// `UpstreamTarget`: where and how one Attempt is sent.
#[derive(Clone, Debug)]
pub(crate) struct UpstreamTarget {
    pub(crate) base_url: String,
    pub(crate) upstream_model_id: String,
    pub(crate) quirks: StoredProviderQuirks,
    /// The Upstream Model's own output limit.
    pub(crate) max_output_tokens: Option<f64>,
    pub(crate) prompt_cache_key: Option<String>,
    pub(crate) service_tier_value: Option<String>,
}

/// `UpstreamHttpRequest`.
#[derive(Clone, Debug)]
pub(crate) struct UpstreamHttpRequest {
    pub(crate) url: String,
    /// Lowercase names; the upstream client merges them with the others.
    pub(crate) headers: Vec<(String, String)>,
    pub(crate) body: String,
    pub(crate) sent_parameters: SentParameters,
    /// The Provider answers only as a stream (`alwaysStreams`); the client
    /// gathers it into one answer.
    pub(crate) is_answered_as_stream: bool,
}

pub(crate) trait UpstreamProtocolConverter: Send + Sync {
    /// `UPSTREAM_PROTOCOLS` value this converter speaks.
    fn protocol(&self) -> &'static str;

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError>;

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError>;

    /// A parser for one streamed answer.
    fn start_stream(&self) -> Box<dyn UpstreamStreamParser>;
}

/// `UpstreamStreamParser`: reads one stream's events in order.
pub(crate) trait UpstreamStreamParser: Send {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError>;

    /// The stream said it is complete; later events are not read.
    fn is_done(&self) -> bool;

    /// The events owed once the stream ended without saying it is complete.
    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError>;
}

/// `JSON.parse` of an event's data, failing with `message`.
pub(crate) fn parse_event_json(data: &str, message: &str) -> Result<Value, UpstreamProtocolError> {
    serde_json::from_str(data).map_err(|_| UpstreamProtocolError(message.to_owned()))
}
