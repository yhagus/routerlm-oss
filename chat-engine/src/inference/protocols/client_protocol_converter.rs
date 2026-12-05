use serde_json::Value;
use time::OffsetDateTime;

use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::internal_format::{
    InferenceRequest, InferenceResponse, InferenceStreamEvent,
};

#[derive(Clone, Debug)]
pub(crate) struct ResponseContext {
    pub(crate) request_id: String,
    pub(crate) model_name: String,
    pub(crate) created_at: OffsetDateTime,
}

pub(crate) trait ClientProtocolConverter: Send + Sync {
    fn protocol(&self) -> &'static str;

    fn parse_request(&self, body: Option<&Value>) -> Result<InferenceRequest, GatewayError>;

    fn write_response(
        &self,
        response: &InferenceResponse,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Value;

    fn start_stream(
        &self,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Box<dyn ClientStreamWriter>;

    fn write_error(&self, error: &GatewayError) -> Value;

    fn write_stream_error(&self, error: &GatewayError) -> String;
}

pub(crate) trait ClientStreamWriter: Send {
    fn start(&mut self) -> String;

    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError>;

    fn end(&mut self) -> String;
}
