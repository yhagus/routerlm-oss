//! What an upstream Protocol converter does, the counterpart of
//! `src/inference/protocols/upstream-protocol-converter.ts`: writes the
//! internal request as that Protocol's HTTP request, byte-stable (ADR 0043),
//! and reads its answer back. Streaming joins it with #128.

use serde_json::Value;
use thiserror::Error;

use crate::inference::models::internal_format::{InferenceRequest, InferenceResponse};
use crate::snapshot::models::snapshot::StoredProviderQuirks;
use crate::usage::models::usage_job::SentParameters;

/// An upstream answer the converter cannot read: a server error.
#[derive(Debug, Error)]
#[error("{0}")]
pub(crate) struct UpstreamProtocolError(pub(crate) String);

/// `UpstreamTarget`: where and how one Attempt is sent.
#[derive(Clone, Debug)]
pub(crate) struct UpstreamTarget {
    pub(crate) base_url: String,
    pub(crate) upstream_model_id: String,
    pub(crate) quirks: StoredProviderQuirks,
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
    ) -> UpstreamHttpRequest;

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError>;
}
