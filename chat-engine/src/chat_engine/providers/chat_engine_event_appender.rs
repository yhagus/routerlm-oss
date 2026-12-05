//! Appends events to the stream the queue worker reads (ADR 0114: writes go
//! back to Nest). An append that fails is retried with the same envelope, so
//! the worker's idempotency key holds; one that keeps failing is logged.

use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use uuid::Uuid;

use crate::chat_engine::models::chat_engine_events::{
    CHAT_ENGINE_EVENT_FIELD, CHAT_ENGINE_EVENT_FORMAT_VERSION, CHAT_ENGINE_EVENTS_MAX_LENGTH,
    CHAT_ENGINE_EVENTS_STREAM, ChatEngineEventEnvelope,
};
use crate::redis::providers::redis_connection::RedisConnection;

const APPEND_ATTEMPTS: u32 = 5;
const FIRST_RETRY_DELAY: Duration = Duration::from_millis(100);

pub(crate) struct ChatEngineEventAppender {
    redis: Arc<RedisConnection>,
}

impl ChatEngineEventAppender {
    pub(crate) fn new(redis: Arc<RedisConnection>) -> Self {
        Self { redis }
    }

    /// Appends one event of `kind`, retrying a failed append.
    pub(crate) async fn append<Payload: Serialize>(&self, kind: &'static str, payload: Payload) {
        self.append_with_id(Uuid::new_v4().to_string(), kind, payload)
            .await;
    }

    /// Appends one event under an id drawn when it was observed, so the
    /// worker applies it once however often it is appended.
    pub(crate) async fn append_with_id<Payload: Serialize>(
        &self,
        id: String,
        kind: &'static str,
        payload: Payload,
    ) {
        let envelope = ChatEngineEventEnvelope {
            id,
            format_version: CHAT_ENGINE_EVENT_FORMAT_VERSION,
            kind,
            payload,
        };
        let event = match serde_json::to_string(&envelope) {
            Ok(event) => event,
            Err(error) => {
                tracing::error!(event_id = %envelope.id, "{kind} event not appended: {error}");
                return;
            }
        };
        let mut retry_delay = FIRST_RETRY_DELAY;
        for attempt in 1..=APPEND_ATTEMPTS {
            match self.append_once(&event).await {
                Ok(()) => return,
                Err(error) if attempt < APPEND_ATTEMPTS => {
                    tracing::warn!(event_id = %envelope.id, "appending a {kind} event failed; retrying: {error}");
                    tokio::time::sleep(retry_delay).await;
                    retry_delay *= 2;
                }
                Err(error) => {
                    tracing::error!(event_id = %envelope.id, "{kind} event lost after {APPEND_ATTEMPTS} attempts: {error}");
                }
            }
        }
    }

    async fn append_once(&self, event: &str) -> redis::RedisResult<()> {
        let mut connection = self.redis.client();
        redis::cmd("XADD")
            .arg(CHAT_ENGINE_EVENTS_STREAM)
            .arg("MAXLEN")
            .arg("~")
            .arg(CHAT_ENGINE_EVENTS_MAX_LENGTH)
            .arg("*")
            .arg(CHAT_ENGINE_EVENT_FIELD)
            .arg(event)
            .query_async::<String>(&mut connection)
            .await
            .map(|_entry_id| ())
    }
}
