//! How an Attempt fails and what the client is told about it, the counterpart
//! of `src/inference/models/attempt-failure.ts`.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::inference::models::gateway_error::{ErrorOrigin, GatewayError, GatewayErrorCode};
use crate::inference::models::upstream_request_id::upstream_request_id_of;

/// `ATTEMPT_FAILURE_REASONS`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AttemptFailureReason {
    RateLimited,
    Timeout,
    BadRequest,
    ServerError,
    ConnectionError,
    Unauthorized,
    StreamInterrupted,
    Exhausted,
    NotInPlan,
}

/// What the upstream answered to a failed Attempt, headers by lowercase name
/// in name order (as `fetch`'s `Headers` lists them).
#[derive(Clone, Debug)]
pub(crate) struct UpstreamFailureResponse {
    pub(crate) headers: BTreeMap<String, String>,
    pub(crate) body: String,
}

#[derive(Clone, Debug)]
pub(crate) struct AttemptFailedError {
    pub(crate) reason: AttemptFailureReason,
    pub(crate) upstream_status: Option<u16>,
    pub(crate) message: String,
    pub(crate) upstream_response: Option<UpstreamFailureResponse>,
}

impl AttemptFailedError {
    pub(crate) fn new(reason: AttemptFailureReason, message: impl Into<String>) -> Self {
        Self {
            reason,
            upstream_status: None,
            message: message.into(),
            upstream_response: None,
        }
    }

    pub(crate) fn upstream_request_id(&self) -> Option<String> {
        self.upstream_response
            .as_ref()
            .and_then(|response| upstream_request_id_of(&response.headers))
    }
}

/// `FAILURE_MESSAGES`: the code and message a client gets for a failure.
fn failure_message(reason: AttemptFailureReason) -> (GatewayErrorCode, &'static str) {
    match reason {
        AttemptFailureReason::RateLimited => (
            GatewayErrorCode::UpstreamRateLimited,
            "The upstream is rate limiting requests; try again later",
        ),
        AttemptFailureReason::Timeout => (
            GatewayErrorCode::UpstreamTimeout,
            "The upstream did not answer in time",
        ),
        AttemptFailureReason::BadRequest => (
            GatewayErrorCode::InvalidRequest,
            "The upstream refused the request as invalid",
        ),
        AttemptFailureReason::ServerError | AttemptFailureReason::Unauthorized => (
            GatewayErrorCode::UpstreamError,
            "The upstream failed to answer",
        ),
        AttemptFailureReason::ConnectionError => (
            GatewayErrorCode::UpstreamError,
            "The upstream could not be reached",
        ),
        AttemptFailureReason::StreamInterrupted => (
            GatewayErrorCode::UpstreamError,
            "The upstream stream broke off",
        ),
        AttemptFailureReason::Exhausted => (
            GatewayErrorCode::UpstreamRateLimited,
            "The Provider Account's Quota Meter has run out (Exhausted); try again later",
        ),
        AttemptFailureReason::NotInPlan => (
            GatewayErrorCode::UpstreamError,
            "The Provider Account's Plan does not cover this model",
        ),
    }
}

/// `gatewayErrorFor`.
pub(crate) fn gateway_error_for(failure: &AttemptFailedError) -> GatewayError {
    let (code, message) = failure_message(failure.reason);
    GatewayError::new(code, message, ErrorOrigin::Upstream)
}

/// `exhaustionError`: what the client gets once no Attempt answered. Cooldown
/// causes join with the Cooldown ticket; until then no account is skipped.
pub(crate) fn exhaustion_error(failures: &[AttemptFailedError]) -> GatewayError {
    let Some(first_failure) = failures.first() else {
        return GatewayError::new(
            GatewayErrorCode::UpstreamError,
            "No upstream is available for this Model",
            ErrorOrigin::Upstream,
        );
    };
    if failures
        .iter()
        .all(|failure| failure.reason == first_failure.reason)
    {
        return gateway_error_for(first_failure);
    }
    GatewayError::new(
        GatewayErrorCode::UpstreamError,
        "The upstream failed to answer",
        ErrorOrigin::Upstream,
    )
}
