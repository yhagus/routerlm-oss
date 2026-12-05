//! How a refused or failed chat request is answered, the counterpart of
//! `src/inference/filters/inference-exception.filter.ts`: a gateway error in
//! the client Protocol's error shape, or Nest's bare 500. A request refused
//! before the handler ran (unreadable body, no valid API Key) still leaves a
//! Usage Log, with an unidentified caller.

use axum::body::Body;
use axum::http::header::{CONTENT_TYPE, RETRY_AFTER, WWW_AUTHENTICATE};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use serde_json::{Value, json};

use crate::inference::models::gateway_error::{
    CONCURRENCY_WAIT_RETRY_AFTER_SECONDS, GatewayError, GatewayErrorCode,
};
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::protocols::client_protocol_converter::ClientProtocolConverter;
use crate::libs::models::client_connection::RequestSender;
use crate::libs::models::js_json::to_js_json;
use crate::usage::jobs::usage_producer::UsageProducer;
use crate::usage::models::usage_job::UsageCaller;

pub(crate) const JSON_CONTENT_TYPE: &str = "application/json; charset=utf-8";

/// A request refused before the handler ran.
pub(crate) struct EarlyRefusal<'a> {
    pub(crate) converter: &'static dyn ClientProtocolConverter,
    pub(crate) request_bytes: u64,
    pub(crate) sender: RequestSender,
    pub(crate) usage: &'a UsageProducer,
}

impl EarlyRefusal<'_> {
    /// Answers `error`, with a `WWW-Authenticate` challenge when the API Key
    /// was refused, and records its Usage Log.
    pub(crate) fn refuse(self, error: &GatewayError, challenge: Option<String>) -> Response {
        let envelope = self.converter.write_error(error);
        let mut meter = UsageMeter::new(
            UsageCaller::Unidentified,
            self.converter.protocol(),
            self.request_bytes,
            self.sender,
        );
        self.usage
            .enqueue(meter.finish_with_error(error, &envelope));
        let mut response = json_response(error.status(), &envelope);
        if let Some(challenge) =
            challenge.and_then(|challenge| HeaderValue::from_str(&challenge).ok())
        {
            response.headers_mut().insert(WWW_AUTHENTICATE, challenge);
        }
        response
    }
}

/// A gateway error in the client Protocol's shape, with `Retry-After` when
/// the request waited past the Concurrency Limit wait budget.
pub(crate) fn gateway_error_response(
    converter: &dyn ClientProtocolConverter,
    error: &GatewayError,
) -> Response {
    let mut response = json_response(error.status(), &converter.write_error(error));
    if error.code == GatewayErrorCode::ConcurrencyWaitExceeded {
        response.headers_mut().insert(
            RETRY_AFTER,
            HeaderValue::from(CONCURRENCY_WAIT_RETRY_AFTER_SECONDS),
        );
    }
    response
}

/// What Nest's base exception filter answers for an unexpected error.
pub(crate) fn internal_error_response() -> Response {
    json_response(
        StatusCode::INTERNAL_SERVER_ERROR.as_u16(),
        &json!({ "statusCode": 500, "message": "Internal server error" }),
    )
}

pub(crate) fn json_response(status: u16, body: &Value) -> Response {
    json_text_response(status, to_js_json(body))
}

pub(crate) fn json_text_response(status: u16, text: String) -> Response {
    let mut response = Response::new(Body::from(text));
    *response.status_mut() =
        StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    response
        .headers_mut()
        .insert(CONTENT_TYPE, HeaderValue::from_static(JSON_CONTENT_TYPE));
    response
}
