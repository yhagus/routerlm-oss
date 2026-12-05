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

/// Every reason, to read one back from its string.
const ATTEMPT_FAILURE_REASONS: [AttemptFailureReason; 9] = [
    AttemptFailureReason::RateLimited,
    AttemptFailureReason::Timeout,
    AttemptFailureReason::BadRequest,
    AttemptFailureReason::ServerError,
    AttemptFailureReason::ConnectionError,
    AttemptFailureReason::Unauthorized,
    AttemptFailureReason::StreamInterrupted,
    AttemptFailureReason::Exhausted,
    AttemptFailureReason::NotInPlan,
];

impl AttemptFailureReason {
    /// The `ATTEMPT_FAILURE_REASONS` value, as Redis and the Usage Log hold it.
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::RateLimited => "rate_limited",
            Self::Timeout => "timeout",
            Self::BadRequest => "bad_request",
            Self::ServerError => "server_error",
            Self::ConnectionError => "connection_error",
            Self::Unauthorized => "unauthorized",
            Self::StreamInterrupted => "stream_interrupted",
            Self::Exhausted => "exhausted",
            Self::NotInPlan => "not_in_plan",
        }
    }

    /// `isAttemptFailureReason`.
    pub(crate) fn of(value: &str) -> Option<Self> {
        ATTEMPT_FAILURE_REASONS
            .into_iter()
            .find(|reason| reason.as_str() == value)
    }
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

    /// `retryAfter`: the upstream's `Retry-After` header, verbatim.
    pub(crate) fn retry_after(&self) -> Option<&str> {
        self.upstream_response
            .as_ref()
            .and_then(|response| response.headers.get("retry-after"))
            .map(String::as_str)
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

/// `exhaustionError`: what the client gets once no Attempt answered.
/// `cooldown_causes` holds, for each serving Provider Account, why it was
/// resting when the request began (`None` when it was not).
pub(crate) fn exhaustion_error(
    failures: &[AttemptFailedError],
    cooldown_causes: &[Option<AttemptFailureReason>],
) -> GatewayError {
    let Some(first_failure) = failures.first() else {
        let is_every_account_skipped_for = |reason: AttemptFailureReason| {
            !cooldown_causes.is_empty()
                && cooldown_causes.iter().all(|cause| *cause == Some(reason))
        };
        for reason in [
            AttemptFailureReason::RateLimited,
            AttemptFailureReason::Exhausted,
        ] {
            if is_every_account_skipped_for(reason) {
                let (code, message) = failure_message(reason);
                return GatewayError::new(code, message, ErrorOrigin::Upstream);
            }
        }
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
