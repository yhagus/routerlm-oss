//! What a client Protocol converter does, the counterpart of
//! `src/inference/protocols/client-protocol-converter.ts`: reads a client's
//! request into the internal format, and writes answers and errors in that
//! Protocol's shape, whole or as server-sent events.

use serde_json::Value;
use time::OffsetDateTime;

use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::internal_format::{
    InferenceRequest, InferenceResponse, InferenceStreamEvent,
};

/// `ResponseContext`: what every answer to one request shares.
#[derive(Clone, Debug)]
pub(crate) struct ResponseContext {
    /// A UUID without dashes.
    pub(crate) request_id: String,
    pub(crate) model_name: String,
    pub(crate) created_at: OffsetDateTime,
}

pub(crate) trait ClientProtocolConverter: Send + Sync {
    /// `CLIENT_PROTOCOLS` value this converter speaks.
    fn protocol(&self) -> &'static str;

    /// `parseRequest`: `body` is `None` when the request had no JSON body.
    fn parse_request(&self, body: Option<&Value>) -> Result<InferenceRequest, GatewayError>;

    fn write_response(
        &self,
        response: &InferenceResponse,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Value;

    /// `startStream`: a writer for one streamed answer.
    fn start_stream(
        &self,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Box<dyn ClientStreamWriter>;

    fn write_error(&self, error: &GatewayError) -> Value;

    /// `writeStreamError`: the event that ends a stream that failed.
    fn write_stream_error(&self, error: &GatewayError) -> String;
}

/// `ClientStreamWriter`: writes one streamed answer's events as text.
pub(crate) trait ClientStreamWriter: Send {
    /// What the stream opens with.
    fn start(&mut self) -> String;

    /// One event; empty when the Protocol writes nothing for it. An error
    /// ends the stream with the gateway's own error event.
    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError>;

    /// What the stream ends with once the upstream completed.
    fn end(&mut self) -> String;
}
