//! `POST /v1/chat/completions`, `/v1/messages` and `/v1/responses`, the
//! counterparts of `createChatCompletion`, `createMessage` and `createResponse` in
//! `src/inference/inference.controller.ts`, with what Nest runs before it:
//! the JSON body parser of `@nestjs/platform-node` (20 MB, strict), the
//! `x-api-key` middleware (ADR 0005) and the API Key guard.
//!
//! The request runs in its own task, so its Usage Log is recorded even when
//! the client goes away: dropping the handler cancels the token the upstream
//! call watches, and the task records a cancelled request. A streamed answer
//! is relayed by the same task; the client leaving closes its channel.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{ConnectInfo, State};
use axum::http::header::{AUTHORIZATION, CONTENT_LENGTH, CONTENT_TYPE, TRANSFER_ENCODING};
use axum::http::{HeaderMap, HeaderName, HeaderValue};
use axum::response::Response;
use futures_util::StreamExt as _;
use serde_json::Value;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use crate::api_keys::providers::api_key_auth::authenticate;
use crate::app_module::AppState;
use crate::inference::commands::handlers::run_inference_handler::{
    InferenceAnswer, RelayEnd, RunInference, execute, relay_stream,
};
use crate::inference::filters::inference_exception_filter::{
    EarlyRefusal, gateway_error_response, internal_error_response, json_text_response,
};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::protocols::anthropic_messages::anthropic_messages_client_converter::ANTHROPIC_MESSAGES_CLIENT_CONVERTER;
use crate::inference::protocols::client_protocol_converter::ClientProtocolConverter;
use crate::inference::protocols::openai_chat::openai_chat_client_converter::OPENAI_CHAT_CLIENT_CONVERTER;
use crate::inference::protocols::openai_responses::openai_responses_client_converter::OPENAI_RESPONSES_CLIENT_CONVERTER;
use crate::inference::providers::attempt_runner::AnswerError;
use crate::libs::models::client_connection::{request_bytes_of, request_sender_of};
use crate::libs::models::event_stream_response::event_stream_response;
use crate::response_cache::providers::response_cache::AnsweredRequest;
use crate::usage::models::usage_job::{UsageCaller, UsageCustomer, UsageJob};

/// `REQUEST_BODY_LIMIT` (`20mb`, as the body parser counts megabytes).
const REQUEST_BODY_LIMIT: usize = 20 * 1024 * 1024;
const JSON_MEDIA_TYPE: &str = "application/json";
const API_KEY_HEADER: &str = "x-api-key";
const RESPONSE_CACHE_HEADER: HeaderName = HeaderName::from_static("x-routerlm-response-cache");
/// The status Nest records for a request whose client went away.
const CLIENT_CLOSED_REQUEST: u16 = 499;
const HTTP_OK: u16 = 200;
const HTTP_INTERNAL_SERVER_ERROR: u16 = 500;
/// Chunks a relay may write ahead of a slow client.
const STREAM_BUFFER_CHUNKS: usize = 16;

pub(crate) async fn create_chat_completion(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    serve(&OPENAI_CHAT_CLIENT_CONVERTER, state, socket, headers, body).await
}

/// `POST /v1/messages` (`createMessage`).
pub(crate) async fn create_message(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    serve(
        &ANTHROPIC_MESSAGES_CLIENT_CONVERTER,
        state,
        socket,
        headers,
        body,
    )
    .await
}

/// `POST /v1/responses` (`createResponse`).
pub(crate) async fn create_response(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    serve(
        &OPENAI_RESPONSES_CLIENT_CONVERTER,
        state,
        socket,
        headers,
        body,
    )
    .await
}

/// Runs one chat request in its client Protocol, in a task of its own.
async fn serve(
    converter: &'static dyn ClientProtocolConverter,
    state: AppState,
    socket: SocketAddr,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let client_gone = CancellationToken::new();
    let cancel_when_dropped = client_gone.clone().drop_guard();
    let (reply, replied) = oneshot::channel();
    state.tasks.spawn(serve_chat_request(
        converter,
        state.clone(),
        socket,
        headers,
        body,
        client_gone,
        reply,
    ));
    let response = replied
        .await
        .unwrap_or_else(|_closed| internal_error_response());
    cancel_when_dropped.disarm();
    response
}

async fn serve_chat_request(
    converter: &'static dyn ClientProtocolConverter,
    state: AppState,
    socket: SocketAddr,
    mut headers: HeaderMap,
    body: Body,
    client_gone: CancellationToken,
    reply: oneshot::Sender<Response>,
) {
    with_api_key_as_bearer(&mut headers);
    let sender = request_sender_of(&headers, socket, &state.trust_proxy);
    let request_bytes = request_bytes_of(&headers);
    let refusal = || EarlyRefusal {
        converter,
        request_bytes,
        sender: sender.clone(),
        usage: &state.usage,
    };

    let body = match read_json_body(&headers, body).await {
        Ok(body) => body,
        Err(error) => {
            let _ = reply.send(refusal().refuse(&error, None));
            return;
        }
    };
    let Some(published) = state.snapshot.current() else {
        let _ = reply.send(internal_error_response());
        return;
    };
    let snapshot = &published.snapshot;
    let principal = match authenticate(&headers, snapshot) {
        Ok(principal) => principal,
        Err(failure) => {
            let error = GatewayError::client(
                GatewayErrorCode::InvalidApiKey,
                "Missing, invalid, revoked or expired API Key",
            );
            let _ = reply.send(refusal().refuse(&error, Some(failure.challenge())));
            return;
        }
    };

    let caller = UsageCaller::ApiKey {
        api_key_id: principal.api_key_id.clone(),
        api_key_name: principal.api_key_name.clone(),
        customer: principal.customer.as_ref().map(|customer| UsageCustomer {
            integration_id: customer.integration_id.clone(),
            integration_name: customer.integration_name.clone(),
            customer_id: customer.customer_id.clone(),
        }),
    };
    let mut meter = UsageMeter::new(caller, converter.protocol(), request_bytes, sender);
    meter.request_received(
        header_list_of(&headers),
        body.clone(),
        snapshot.captures_prompts,
    );
    let command = RunInference {
        converter,
        body: body.as_ref(),
        principal: &principal,
        headers: &headers,
        client_gone: &client_gone,
    };
    let (response, job) = match execute(&state.inference, snapshot, command, &mut meter).await {
        Ok(InferenceAnswer::Stream(streamed)) => {
            let (client, chunks) = mpsc::channel(STREAM_BUFFER_CHUNKS);
            let _ = reply.send(event_stream_response(chunks));
            let end = relay_stream(streamed, converter, snapshot, &mut meter, &client).await;
            let job = meter.finish(HTTP_OK, end == RelayEnd::ClientCancelled);
            record_chosen_affinity(&state, &mut meter, &job);
            state.usage.enqueue(job);
            return;
        }
        Ok(InferenceAnswer::Json {
            json,
            response_cache,
            to_keep,
        }) => {
            meter.response_written(json.len());
            let job = meter.finish(HTTP_OK, false);
            record_chosen_affinity(&state, &mut meter, &job);
            if let Some(question) = to_keep {
                let answered = AnsweredRequest {
                    body: json.clone(),
                    usage: job.usage,
                    finish_reason: job.finish_reason,
                    tool_call_count: job.tool_call_count,
                };
                let ttl_seconds = snapshot.response_cache_ttl_seconds;
                let inference = Arc::clone(&state.inference);
                state.tasks.spawn(async move {
                    inference
                        .response_cache
                        .keep(&question, answered, ttl_seconds)
                        .await;
                });
            }
            let mut response = json_text_response(HTTP_OK, json);
            if let Some(outcome) = response_cache {
                response.headers_mut().insert(
                    RESPONSE_CACHE_HEADER,
                    HeaderValue::from_static(outcome.as_str()),
                );
            }
            (Some(response), job)
        }
        Err(AnswerError::Gateway(error)) => {
            let job = meter.finish_with_error(&error, &converter.write_error(&error));
            (Some(gateway_error_response(converter, &error)), job)
        }
        Err(AnswerError::ClientCancelled) => (None, meter.finish(CLIENT_CLOSED_REQUEST, true)),
        // Nest records nothing for a client that left while waiting in line.
        Err(AnswerError::SlotWaitAbandoned) => return,
        Err(AnswerError::Internal(message)) => {
            tracing::error!("chat request failed in the gateway: {message}");
            meter.failed_in_gateway();
            (
                Some(internal_error_response()),
                meter.finish(HTTP_INTERNAL_SERVER_ERROR, false),
            )
        }
    };
    if let Some(response) = response {
        let _ = reply.send(response);
    }
    state.usage.enqueue(job);
}

/// `ApiKeyHeaderMiddleware`: an `x-api-key` header stands for a Bearer token
/// when the request has no `Authorization` header.
fn with_api_key_as_bearer(headers: &mut HeaderMap) {
    if headers.contains_key(AUTHORIZATION) {
        return;
    }
    let bearer = headers
        .get(API_KEY_HEADER)
        .and_then(|key| HeaderValue::from_bytes(&[b"Bearer ", key.as_bytes()].concat()).ok());
    if let Some(bearer) = bearer {
        headers.insert(AUTHORIZATION, bearer);
    }
}

/// The request's headers as Node lists them: lowercase names in arrival
/// order, repeated ones joined with `, `.
fn header_list_of(headers: &HeaderMap) -> Vec<(String, String)> {
    let mut list: Vec<(String, String)> = Vec::new();
    for (name, value) in headers {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        match list
            .iter_mut()
            .find(|(existing, _)| existing == name.as_str())
        {
            Some((_, joined)) => {
                joined.push_str(", ");
                joined.push_str(&value);
            }
            None => list.push((name.as_str().to_owned(), value)),
        }
    }
    list
}

/// The JSON body parser: `None` for a request without a body or of another
/// content type; `{}` for an empty body; a 400 for one that is not a JSON
/// object or array, and a 413 past the limit.
async fn read_json_body(headers: &HeaderMap, body: Body) -> Result<Option<Value>, GatewayError> {
    let has_body = headers.contains_key(TRANSFER_ENCODING)
        || headers
            .get(CONTENT_LENGTH)
            .and_then(|length| length.to_str().ok())
            .is_some_and(|length| length.trim().parse::<f64>().is_ok());
    let is_json = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|media_type| media_type.trim().eq_ignore_ascii_case(JSON_MEDIA_TYPE));
    if !has_body || !is_json {
        return Ok(None);
    }
    if request_bytes_of(headers) > REQUEST_BODY_LIMIT as u64 {
        return Err(too_large());
    }
    let bytes = read_limited(body).await?;
    let text = String::from_utf8_lossy(&bytes);
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let first = text.trim_start().chars().next();
    match first {
        None => return Ok(Some(Value::Object(serde_json::Map::new()))),
        Some('{' | '[') => {}
        Some(_) => return Err(unreadable_json()),
    }
    let parsed: Value = serde_json::from_str(text).map_err(|_| unreadable_json())?;
    if is_poisoned(&parsed) {
        return Err(unreadable_json());
    }
    Ok(Some(parsed))
}

async fn read_limited(body: Body) -> Result<Bytes, GatewayError> {
    let mut chunks = body.into_data_stream();
    let mut collected = Vec::new();
    while let Some(chunk) = chunks.next().await {
        let chunk = chunk.map_err(|_| unreadable_json())?;
        if collected.len() + chunk.len() > REQUEST_BODY_LIMIT {
            return Err(too_large());
        }
        collected.extend_from_slice(&chunk);
    }
    Ok(Bytes::from(collected))
}

/// `secure-json-parse`'s refusal: a `__proto__` key, or a `constructor` key
/// holding a `prototype`.
fn is_poisoned(value: &Value) -> bool {
    match value {
        Value::Array(items) => items.iter().any(is_poisoned),
        Value::Object(object) => {
            object.contains_key("__proto__")
                || object
                    .get("constructor")
                    .and_then(Value::as_object)
                    .is_some_and(|constructor| constructor.contains_key("prototype"))
                || object.values().any(is_poisoned)
        }
        _ => false,
    }
}

fn unreadable_json() -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::InvalidRequest,
        "The request body could not be read as JSON",
    )
}

fn too_large() -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::RequestTooLarge,
        "The request body is over the size limit",
    )
}

/// Writes the Affinity the answer chose, with the Usage Log's token counts.
fn record_chosen_affinity(state: &AppState, meter: &mut UsageMeter, job: &UsageJob) {
    if let Some(chosen) = meter.take_chosen_affinity() {
        state
            .inference
            .attempts
            .affinities()
            .record(chosen, job.usage);
    }
}
