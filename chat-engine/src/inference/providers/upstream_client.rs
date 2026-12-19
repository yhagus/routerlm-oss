use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;

use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, UpstreamFailureResponse,
};
use crate::inference::models::internal_format::{
    InferenceRequest, InferenceResponse, InferenceStreamEvent,
};
use crate::inference::models::quota_exhausted_error::carries_provider_error_code;
use crate::inference::models::upstream_request_id::upstream_request_id_of;
use crate::inference::protocols::gather_stream::StreamGatherer;
use crate::inference::protocols::server_sent_events::ServerSentEventDecoder;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamStreamParser,
    UpstreamTarget,
};
use crate::libs::models::bun_fetch_headers::headers_in_bun_fetch_order;
use crate::libs::models::gateway_version::GATEWAY_USER_AGENT;
use crate::libs::providers::outbound_fetch::{
    PublicAddressResolver, assert_public_https_url, private_upstream_refusal_of,
};
use crate::snapshot::models::snapshot::StoredProviderQuirks;
use crate::usage::models::usage_job::SentParameters;

pub(crate) const DEFAULT_TIMEOUTS: AttemptTimeouts = AttemptTimeouts {
    connect: Duration::from_millis(20_000),
    first_token: Duration::from_millis(60_000),
    total: Duration::from_millis(600_000),
};

#[derive(Clone, Copy, Debug)]
pub(crate) struct AttemptTimeouts {
    pub(crate) connect: Duration,
    pub(crate) first_token: Duration,
    pub(crate) total: Duration,
}

pub(crate) struct UpstreamCall<'a> {
    pub(crate) provider_slug: &'a str,
    pub(crate) converter: &'static dyn UpstreamProtocolConverter,
    pub(crate) request: &'a InferenceRequest,
    pub(crate) target: UpstreamTarget,
    pub(crate) auth_headers: Vec<(String, String)>,
    pub(crate) forwarded_headers: Vec<(String, String)>,
    pub(crate) timeouts: AttemptTimeouts,
    pub(crate) allows_private_upstreams: bool,
    pub(crate) identifies_gateway_upstream: bool,
}

pub(crate) struct CompletedAttempt {
    pub(crate) response: InferenceResponse,
    pub(crate) upstream_status: u16,
    pub(crate) upstream_request_id: Option<String>,
}

pub(crate) enum AttemptError {
    Failed(AttemptFailedError),
    ClientCancelled,
    Internal(String),
}

#[derive(Clone, Copy)]
enum Deadline {
    Connect,
    FirstToken,
    Total,
}

impl Deadline {
    fn exceeded(self) -> AttemptFailedError {
        let name = match self {
            Self::Connect => "connectMs",
            Self::FirstToken => "firstTokenMs",
            Self::Total => "totalMs",
        };
        AttemptFailedError::new(
            AttemptFailureReason::Timeout,
            format!("Upstream deadline exceeded: {name}"),
        )
    }
}

enum StreamReadError {
    Protocol(UpstreamProtocolError),
    Body(reqwest::Error),
}

impl StreamReadError {
    fn failure(self, is_streaming: bool) -> AttemptFailedError {
        let (reason, message) = match self {
            Self::Protocol(error) => (AttemptFailureReason::ServerError, error.0),
            Self::Body(error) => (AttemptFailureReason::ConnectionError, error.to_string()),
        };
        let reason = if is_streaming {
            AttemptFailureReason::StreamInterrupted
        } else {
            reason
        };
        AttemptFailedError::new(reason, message)
    }
}

struct UpstreamEventReader {
    body: reqwest::Response,
    decoder: ServerSentEventDecoder,
    parser: Box<dyn UpstreamStreamParser>,
    is_ended: bool,
    deferred_failure: Option<UpstreamProtocolError>,
}

impl UpstreamEventReader {
    fn new(body: reqwest::Response, parser: Box<dyn UpstreamStreamParser>) -> Self {
        Self {
            body,
            decoder: ServerSentEventDecoder::default(),
            parser,
            is_ended: false,
            deferred_failure: None,
        }
    }

    async fn next_batch(&mut self) -> Result<Option<Vec<InferenceStreamEvent>>, StreamReadError> {
        if let Some(failure) = self.deferred_failure.take() {
            return Err(StreamReadError::Protocol(failure));
        }
        while !self.is_ended {
            let batch = match self.body.chunk().await.map_err(StreamReadError::Body)? {
                Some(chunk) => {
                    let events = self.decoder.push(&chunk);
                    self.events_of(&events)
                }
                None => self.last_events(),
            }
            .map_err(StreamReadError::Protocol)?;
            if !batch.is_empty() {
                return Ok(Some(batch));
            }
        }
        Ok(None)
    }

    fn events_of(
        &mut self,
        server_sent_events: &[crate::inference::protocols::server_sent_events::ServerSentEvent],
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let mut events = Vec::new();
        for server_sent_event in server_sent_events {
            match self.parser.parse(server_sent_event) {
                Ok(parsed) => events.extend(parsed),
                Err(error) => return self.fail_after(events, error),
            }
            if self.parser.is_done() {
                self.is_ended = true;
                break;
            }
        }
        Ok(events)
    }

    fn last_events(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let last = self.decoder.end();
        let mut events = self.events_of(&last)?;
        if self.is_ended {
            return Ok(events);
        }
        self.is_ended = true;
        match self.parser.end() {
            Ok(owed) => events.extend(owed),
            Err(error) => return self.fail_after(events, error),
        }
        Ok(events)
    }

    fn fail_after(
        &mut self,
        events: Vec<InferenceStreamEvent>,
        error: UpstreamProtocolError,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        if events.is_empty() {
            return Err(error);
        }
        self.deferred_failure = Some(error);
        self.is_ended = true;
        Ok(events)
    }
}

pub(crate) struct UpstreamStream {
    first_batch: Option<Vec<InferenceStreamEvent>>,
    events: UpstreamEventReader,
    total_deadline: Instant,
    pub(crate) upstream_status: u16,
    pub(crate) upstream_request_id: Option<String>,
}

impl UpstreamStream {
    pub(crate) async fn next_batch(
        &mut self,
    ) -> Result<Option<Vec<InferenceStreamEvent>>, AttemptFailedError> {
        if let Some(first) = self.first_batch.take() {
            return Ok(Some(first));
        }
        tokio::select! {
            () = tokio::time::sleep_until(self.total_deadline) => Err(Deadline::Total.exceeded()),
            batch = self.events.next_batch() => batch.map_err(|error| error.failure(true)),
        }
    }
}

pub(crate) struct UpstreamClient {
    streaming: Clients,
    complete: Clients,
}

struct Clients {
    http: reqwest::Client,
    public_http: reqwest::Client,
}

impl Clients {
    fn new(streaming: bool) -> reqwest::Result<Self> {
        let builder = || {
            let client =
                reqwest::Client::builder().redirect(reqwest::redirect::Policy::custom(|attempt| {
                    attempt.error("the upstream answered with a redirect")
                }));
            if streaming {
                client.connect_timeout(Duration::from_secs(10))
            } else {
                client
            }
        };
        Ok(Self {
            http: builder().build()?,
            public_http: builder()
                .dns_resolver(Arc::new(PublicAddressResolver))
                .build()?,
        })
    }
}

impl UpstreamClient {
    pub(crate) fn new() -> reqwest::Result<Self> {
        Ok(Self {
            streaming: Clients::new(true)?,
            complete: Clients::new(false)?,
        })
    }

    pub(crate) async fn complete(
        &self,
        call: UpstreamCall<'_>,
        client_gone: &CancellationToken,
        on_request_written: impl FnOnce(SentParameters),
    ) -> Result<CompletedAttempt, AttemptError> {
        let total_deadline = Instant::now() + call.timeouts.total;
        let attempt = self.complete_within_deadline(call, on_request_written);
        tokio::select! {
            () = client_gone.cancelled() => Err(AttemptError::ClientCancelled),
            () = tokio::time::sleep_until(total_deadline) => {
                Err(AttemptError::Failed(Deadline::Total.exceeded()))
            }
            answered = attempt => answered.map_err(AttemptError::Failed),
        }
    }

    async fn complete_within_deadline(
        &self,
        call: UpstreamCall<'_>,
        on_request_written: impl FnOnce(SentParameters),
    ) -> Result<CompletedAttempt, AttemptFailedError> {
        let written = write_request(&call)?;
        on_request_written(written.sent_parameters);
        let is_answered_as_stream = written.is_answered_as_stream;
        let response = self.send(&call, written).await?;
        let status = response.status().as_u16();
        let response_headers = headers_of(response.headers());
        let upstream_request_id = upstream_request_id_of(&response_headers);
        if is_answered_as_stream {
            let mut events = UpstreamEventReader::new(response, call.converter.start_stream());
            let mut gatherer = StreamGatherer::default();
            while let Some(batch) = events
                .next_batch()
                .await
                .map_err(|error| error.failure(false))?
            {
                batch.into_iter().for_each(|event| gatherer.push(event));
            }
            return Ok(CompletedAttempt {
                response: gatherer.finish(),
                upstream_status: status,
                upstream_request_id,
            });
        }
        let body = response.text().await.map_err(connection_failure)?;
        let exhausted_codes = call
            .target
            .quirks
            .exhausted_error_codes
            .as_deref()
            .unwrap_or_default();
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

    pub(crate) async fn open_stream(
        &self,
        call: UpstreamCall<'_>,
        client_gone: &CancellationToken,
        on_request_written: impl FnOnce(SentParameters),
    ) -> Result<UpstreamStream, AttemptError> {
        let started = Instant::now();
        let total_deadline = started + call.timeouts.total;
        let opening = async {
            let written = write_request(&call).map_err(AttemptError::Failed)?;
            let request_bytes = written.body.len();
            on_request_written(written.sent_parameters);
            let response = within(
                started + call.timeouts.connect,
                Deadline::Connect,
                self.send(&call, written),
            )
            .await?
            .map_err(AttemptError::Failed)?;
            let headers_ms = started.elapsed().as_millis();
            let upstream_status = response.status().as_u16();
            let upstream_request_id = upstream_request_id_of(&headers_of(response.headers()));
            let mut events = UpstreamEventReader::new(response, call.converter.start_stream());
            let first_batch = within(
                Instant::now() + call.timeouts.first_token,
                Deadline::FirstToken,
                events.next_batch(),
            )
            .await?
            .map_err(|error| AttemptError::Failed(error.failure(false)))?;
            tracing::debug!(
                provider = call.provider_slug,
                request_bytes,
                headers_ms,
                first_batch_ms = started.elapsed().as_millis(),
                "Upstream stream opened"
            );
            if headers_ms >= 10_000 {
                tracing::info!(
                    provider = call.provider_slug,
                    request_bytes,
                    headers_ms,
                    "Upstream headers arrived beyond the previous deadline"
                );
            }
            Ok(UpstreamStream {
                first_batch,
                events,
                total_deadline,
                upstream_status,
                upstream_request_id,
            })
        };
        tokio::select! {
            () = client_gone.cancelled() => Err(AttemptError::ClientCancelled),
            () = tokio::time::sleep_until(total_deadline) => {
                Err(AttemptError::Failed(Deadline::Total.exceeded()))
            }
            opened = opening => opened,
        }
    }

    async fn send(
        &self,
        call: &UpstreamCall<'_>,
        written: UpstreamHttpRequest,
    ) -> Result<reqwest::Response, AttemptFailedError> {
        let agent = if call.identifies_gateway_upstream {
            GATEWAY_USER_AGENT
        } else {
            ""
        };
        let mut headers = vec![("user-agent".to_owned(), agent.to_owned())];
        let fixed_headers = call
            .target
            .quirks
            .fixed_headers
            .iter()
            .flatten()
            .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned())));
        for (name, value) in call
            .forwarded_headers
            .iter()
            .cloned()
            .chain(written.headers)
            .chain(fixed_headers)
            .chain(call.auth_headers.iter().cloned())
        {
            set_header(&mut headers, name, value);
        }
        let clients = if call.request.stream.is_some() {
            &self.streaming
        } else {
            &self.complete
        };
        let http = if call.allows_private_upstreams {
            &clients.http
        } else {
            assert_public_https_url(&written.url).map_err(|refusal| {
                AttemptFailedError::new(AttemptFailureReason::ConnectionError, refusal.to_string())
            })?;
            &clients.public_http
        };
        let mut sent = http.post(&written.url).body(written.body);
        for (name, value) in headers_in_bun_fetch_order(headers, &written.url) {
            sent = sent.header(name, value);
        }
        let response = sent.send().await.map_err(send_failure)?;
        let status = response.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(response);
        }
        let response_headers = headers_of(response.headers());
        let body = response.text().await.map_err(connection_failure)?;
        Err(AttemptFailedError {
            reason: failure_reason_of(status, &body, &call.target.quirks),
            upstream_status: Some(status),
            message: format!("The upstream answered {status}"),
            upstream_response: Some(UpstreamFailureResponse {
                headers: response_headers,
                body,
            }),
        })
    }
}

fn write_request(call: &UpstreamCall<'_>) -> Result<UpstreamHttpRequest, AttemptFailedError> {
    call.converter
        .write_request(call.request, &call.target)
        .map_err(|error| AttemptFailedError::new(AttemptFailureReason::ConnectionError, error.0))
}

async fn within<T>(
    deadline: Instant,
    name: Deadline,
    step: impl Future<Output = T>,
) -> Result<T, AttemptError> {
    tokio::time::timeout_at(deadline, step)
        .await
        .map_err(|_elapsed| AttemptError::Failed(name.exceeded()))
}

fn set_header(headers: &mut Vec<(String, String)>, name: String, value: String) {
    match headers
        .iter_mut()
        .find(|(existing, _)| existing.eq_ignore_ascii_case(&name))
    {
        Some(existing) => *existing = (name, value),
        None => headers.push((name, value)),
    }
}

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

fn send_failure(error: reqwest::Error) -> AttemptFailedError {
    if error.is_connect() && error.is_timeout() {
        return AttemptFailedError::new(
            AttemptFailureReason::Timeout,
            "Upstream connection timed out".to_owned(),
        );
    }
    let message =
        private_upstream_refusal_of(&error).map_or_else(|| error.to_string(), ToString::to_string);
    AttemptFailedError::new(AttemptFailureReason::ConnectionError, message)
}

fn connection_failure(error: reqwest::Error) -> AttemptFailedError {
    AttemptFailedError::new(AttemptFailureReason::ConnectionError, error.to_string())
}

fn failure_reason_of(
    status: u16,
    body: &str,
    quirks: &StoredProviderQuirks,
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
