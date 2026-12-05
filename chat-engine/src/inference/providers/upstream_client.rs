//! Sends one Attempt upstream, the counterpart of
//! `src/inference/providers/upstream-client.ts`: never retries (ADR 0049),
//! refuses redirects, and bounds a non-stream Attempt by its total timeout
//! alone (ADR 0050). Streams join with #128.

use std::collections::BTreeMap;
use std::time::Duration;

use serde_json::Value;
use tokio_util::sync::CancellationToken;

use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, UpstreamFailureResponse,
};
use crate::inference::models::internal_format::{InferenceRequest, InferenceResponse};
use crate::inference::models::quota_exhausted_error::carries_provider_error_code;
use crate::inference::models::upstream_request_id::upstream_request_id_of;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamProtocolConverter, UpstreamTarget,
};
use crate::libs::models::gateway_version::GATEWAY_USER_AGENT;
use crate::usage::models::usage_job::SentParameters;

/// `DEFAULT_TIMEOUTS.totalMs`.
pub(crate) const DEFAULT_TOTAL_TIMEOUT: Duration = Duration::from_millis(600_000);

/// `UpstreamCall`.
pub(crate) struct UpstreamCall<'a> {
    pub(crate) converter: &'static dyn UpstreamProtocolConverter,
    pub(crate) request: &'a InferenceRequest,
    pub(crate) target: UpstreamTarget,
    pub(crate) auth_headers: Vec<(String, String)>,
    pub(crate) forwarded_headers: Vec<(String, String)>,
    pub(crate) total_timeout: Duration,
}

/// `CompletedAttempt`.
pub(crate) struct CompletedAttempt {
    pub(crate) response: InferenceResponse,
    pub(crate) upstream_status: u16,
    pub(crate) upstream_request_id: Option<String>,
}

/// Why an Attempt brought no answer.
pub(crate) enum AttemptError {
    Failed(AttemptFailedError),
    /// The client went away; nothing more is sent or recorded as a failure.
    ClientCancelled,
    /// A fault of the gateway, not of the upstream: a 500.
    Internal(String),
}

pub(crate) struct UpstreamClient {
    http: reqwest::Client,
}

impl UpstreamClient {
    pub(crate) fn new() -> reqwest::Result<Self> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::custom(|attempt| {
                attempt.error("the upstream answered with a redirect")
            }))
            .build()?;
        Ok(Self { http })
    }

    /// `complete`: one non-stream Attempt. `on_request_written` gets the
    /// parameters the written request carries.
    pub(crate) async fn complete(
        &self,
        call: UpstreamCall<'_>,
        client_gone: &CancellationToken,
        on_request_written: impl FnOnce(SentParameters),
    ) -> Result<CompletedAttempt, AttemptError> {
        let total_timeout = call.total_timeout;
        let attempt = self.complete_within_deadline(call, on_request_written);
        tokio::select! {
            () = client_gone.cancelled() => Err(AttemptError::ClientCancelled),
            answered = tokio::time::timeout(total_timeout, attempt) => match answered {
                Ok(answered) => answered.map_err(AttemptError::Failed),
                Err(_elapsed) => Err(AttemptError::Failed(AttemptFailedError::new(
                    AttemptFailureReason::Timeout,
                    "Upstream deadline exceeded: totalMs",
                ))),
            },
        }
    }

    async fn complete_within_deadline(
        &self,
        call: UpstreamCall<'_>,
        on_request_written: impl FnOnce(SentParameters),
    ) -> Result<CompletedAttempt, AttemptFailedError> {
        let written = call.converter.write_request(call.request, &call.target);
        on_request_written(written.sent_parameters);
        if written.is_answered_as_stream {
            // Gathering a stream into one answer joins with streaming (#128).
            return Err(AttemptFailedError::new(
                AttemptFailureReason::ServerError,
                "Providers that always stream are not served by the chat engine yet",
            ));
        }
        let mut headers = vec![("user-agent".to_owned(), GATEWAY_USER_AGENT.to_owned())];
        let fixed_headers = call
            .target
            .quirks
            .fixed_headers
            .iter()
            .flatten()
            .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned())));
        for (name, value) in call
            .forwarded_headers
            .into_iter()
            .chain(written.headers)
            .chain(fixed_headers)
            .chain(call.auth_headers)
        {
            set_header(&mut headers, name, value);
        }
        let mut sent = self.http.post(&written.url).body(written.body);
        for (name, value) in headers {
            sent = sent.header(name, value);
        }
        let response = sent.send().await.map_err(connection_failure)?;
        let status = response.status().as_u16();
        let response_headers = headers_of(response.headers());
        let body = response.text().await.map_err(connection_failure)?;
        let quirks = &call.target.quirks;
        if !(200..300).contains(&status) {
            return Err(AttemptFailedError {
                reason: failure_reason_of(status, &body, quirks),
                upstream_status: Some(status),
                message: format!("The upstream answered {status}"),
                upstream_response: Some(UpstreamFailureResponse {
                    headers: response_headers,
                    body,
                }),
            });
        }
        let upstream_request_id = upstream_request_id_of(&response_headers);
        let exhausted_codes = quirks.exhausted_error_codes.as_deref().unwrap_or_default();
        if carries_provider_error_code(&body, exhausted_codes) {
            return Err(AttemptFailedError {
                reason: AttemptFailureReason::Exhausted,
                upstream_status: Some(status),
                message: format!("The upstream answered {status} with an Exhausted error code"),
                upstream_response: Some(UpstreamFailureResponse {
                    headers: response_headers,
                    body,
                }),
            });
        }
        let parsed: Value = serde_json::from_str(&body).map_err(|_| {
            AttemptFailedError::new(
                AttemptFailureReason::ServerError,
                "The upstream answered with a body that is not JSON",
            )
        })?;
        let response = call
            .converter
            .parse_response(parsed)
            .map_err(|error| AttemptFailedError::new(AttemptFailureReason::ServerError, error.0))?;
        Ok(CompletedAttempt {
            response,
            upstream_status: status,
            upstream_request_id,
        })
    }
}

/// Sets a header the way a later key wins in Nest's header object.
fn set_header(headers: &mut Vec<(String, String)>, name: String, value: String) {
    let name = name.to_ascii_lowercase();
    match headers.iter_mut().find(|(existing, _)| *existing == name) {
        Some(existing) => existing.1 = value,
        None => headers.push((name, value)),
    }
}

/// `Object.fromEntries(response.headers.entries())`: lowercase names in name
/// order, repeated headers joined with `, `.
fn headers_of(headers: &reqwest::header::HeaderMap) -> BTreeMap<String, String> {
    let mut collected: BTreeMap<String, String> = BTreeMap::new();
    for (name, value) in headers {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        collected
            .entry(name.as_str().to_owned())
            .and_modify(|joined| {
                joined.push_str(", ");
                joined.push_str(&value);
            })
            .or_insert(value);
    }
    collected
}

fn connection_failure(error: reqwest::Error) -> AttemptFailedError {
    AttemptFailedError::new(AttemptFailureReason::ConnectionError, error.to_string())
}

/// `failureReasonOf`.
fn failure_reason_of(
    status: u16,
    body: &str,
    quirks: &crate::snapshot::models::snapshot::StoredProviderQuirks,
) -> AttemptFailureReason {
    if carries_provider_error_code(
        body,
        quirks.exhausted_error_codes.as_deref().unwrap_or_default(),
    ) {
        return AttemptFailureReason::Exhausted;
    }
    if carries_provider_error_code(
        body,
        quirks
            .not_in_plan_error_codes
            .as_deref()
            .unwrap_or_default(),
    ) {
        return AttemptFailureReason::NotInPlan;
    }
    match status {
        429 => AttemptFailureReason::RateLimited,
        401 | 403 => AttemptFailureReason::Unauthorized,
        500.. => AttemptFailureReason::ServerError,
        _ => AttemptFailureReason::BadRequest,
    }
}
