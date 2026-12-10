use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{ConnectInfo, State};
use axum::http::header::{AUTHORIZATION, CONTENT_LENGTH, CONTENT_TYPE, TRANSFER_ENCODING};
use axum::http::{HeaderMap, HeaderName, HeaderValue};
use axum::response::Response;
use http_body_util::LengthLimitError;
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
use crate::snapshot::models::published_snapshot::PublishedSnapshot;
use crate::usage::models::usage_job::{UsageCaller, UsageCustomer};

const REQUEST_BODY_LIMIT: usize = 20 * 1024 * 1024;
const JSON_MEDIA_TYPE: &str = "application/json";
const API_KEY_HEADER: &str = "x-api-key";
const RESPONSE_CACHE_HEADER: HeaderName = HeaderName::from_static("x-routerlm-response-cache");
const CHAT_ENGINE_HEADER: HeaderName = HeaderName::from_static("x-routerlm-chat-engine");
const NOT_READY: &str = "not-ready";
const CLIENT_CLOSED_REQUEST: u16 = 499;
const HTTP_OK: u16 = 200;
const HTTP_INTERNAL_SERVER_ERROR: u16 = 500;
const STREAM_BUFFER_CHUNKS: usize = 16;

pub(crate) async fn create_chat_completion(
    State(state): State<AppState>,
    ConnectInfo(socket): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    serve(&OPENAI_CHAT_CLIENT_CONVERTER, state, socket, headers, body).await
}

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

struct ClientRequest {
    socket: SocketAddr,
    headers: HeaderMap,
    body: Body,
}

async fn serve(
    converter: &'static dyn ClientProtocolConverter,
    state: AppState,
    socket: SocketAddr,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let Some(published) = state.snapshot.current() else {
        return not_ready_response(converter);
    };
    let client_gone = CancellationToken::new();
    let cancel_when_dropped = client_gone.clone().drop_guard();
    let (reply, replied) = oneshot::channel();
    state.tasks.spawn(serve_chat_request(
        converter,
        state.clone(),
        published,
        ClientRequest {
            socket,
            headers,
            body,
        },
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
    published: Arc<PublishedSnapshot>,
    request: ClientRequest,
    client_gone: CancellationToken,
    reply: oneshot::Sender<Response>,
) {
    let ClientRequest {
        socket,
        mut headers,
        body,
    } = request;
    with_api_key_as_bearer(&mut headers);
    let sender = request_sender_of(&headers, socket, &state.trust_proxy);
    let request_bytes = request_bytes_of(&headers);
    let refusal = || EarlyRefusal {
        converter,
        request_bytes,
        sender: sender.clone(),
    };

    let body = match read_json_body(&headers, body).await {
        Ok(body) => body,
        Err(error) => {
            let (response, job) = refusal().refuse(&error, None);
            let _ = reply.send(response);
            state.usage.enqueue(job);
            return;
        }
    };
    let snapshot = &published.snapshot;
    let principal = match authenticate(&headers, snapshot) {
        Ok(principal) => principal,
        Err(failure) => {
            let error = GatewayError::client(
                GatewayErrorCode::InvalidApiKey,
                "Missing, invalid, revoked or expired API Key",
            );
            let (response, job) = refusal().refuse(&error, Some(failure.challenge()));
            let _ = reply.send(response);
            state.usage.enqueue(job);
            return;
        }
    };

    let caller = UsageCaller::ApiKey {
        api_key_id: principal.api_key_id.clone(),
        api_key_name: principal.api_key_name.clone(),
        spend_limit_mode: principal.spend_limit_mode,
        customer: principal.customer.as_ref().map(|customer| UsageCustomer {
            integration_id: customer.integration_id.clone(),
            integration_name: customer.integration_name.clone(),
            customer_id: customer.customer_id.clone(),
        }),
        model_allowance: None,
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
            state.inference.record_chosen_affinity(&mut meter, &job);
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
            state.inference.record_chosen_affinity(&mut meter, &job);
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

fn not_ready_response(converter: &dyn ClientProtocolConverter) -> Response {
    let error = GatewayError::gateway(
        GatewayErrorCode::ChatEngineNotReady,
        "The chat engine holds no snapshot yet",
    );
    let mut response = gateway_error_response(converter, &error);
    response
        .headers_mut()
        .insert(CHAT_ENGINE_HEADER, HeaderValue::from_static(NOT_READY));
    response
}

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
    axum::body::to_bytes(body, REQUEST_BODY_LIMIT)
        .await
        .map_err(|error| {
            let is_over_limit = std::error::Error::source(&error)
                .is_some_and(|source| source.is::<LengthLimitError>());
            if is_over_limit {
                too_large()
            } else {
                unreadable_json()
            }
        })
}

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
