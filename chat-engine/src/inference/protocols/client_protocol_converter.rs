//! What a client Protocol converter does, the counterpart of
//! `src/inference/protocols/client-protocol-converter.ts`: reads a client's
//! request into the internal format, and writes answers and errors in that
//! Protocol's shape. The stream writer joins it with #128.

use serde_json::Value;
use time::OffsetDateTime;

use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::internal_format::{InferenceRequest, InferenceResponse};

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

    fn write_error(&self, error: &GatewayError) -> Value;
}
