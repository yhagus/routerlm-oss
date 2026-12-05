//! A streamed answer's HTTP response, the counterpart of
//! `src/libs/models/event-stream-response.ts`.

use std::convert::Infallible;

use axum::body::{Body, Bytes};
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::http::{HeaderName, HeaderValue};
use axum::response::Response;
use tokio::sync::mpsc;

const EVENT_STREAM_CONTENT_TYPE: &str = "text/event-stream; charset=utf-8";
const NO_CACHE: &str = "no-cache";
/// Asks a proxy in front (nginx) not to buffer the events.
const ACCEL_BUFFERING: HeaderName = HeaderName::from_static("x-accel-buffering");

/// `eventStreamResponse`: a 200 whose body is what `chunks` receives. The
/// sender sees the channel closed once the client goes away.
pub(crate) fn event_stream_response(chunks: mpsc::Receiver<Bytes>) -> Response {
    let body = futures_util::stream::unfold(chunks, |mut chunks| async move {
        let chunk = chunks.recv().await?;
        Some((Ok::<Bytes, Infallible>(chunk), chunks))
    });
    let mut response = Response::new(Body::from_stream(body));
    let headers = response.headers_mut();
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static(EVENT_STREAM_CONTENT_TYPE),
    );
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(NO_CACHE));
    headers.insert(ACCEL_BUFFERING, HeaderValue::from_static("no"));
    response
}
