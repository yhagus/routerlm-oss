//! The event stream the engine writes and the queue worker reads, the
//! counterpart of `src/chat-engine/models/chat-engine-events.ts` and
//! `docs/chat-engine/events.md`.

use serde::Serialize;

pub(crate) const CHAT_ENGINE_EVENTS_STREAM: &str = "routerlm:chat-engine:events";
/// The stream's approximate cap (`MAXLEN ~`).
pub(crate) const CHAT_ENGINE_EVENTS_MAX_LENGTH: u64 = 100_000;
/// The one field of an entry; it holds the JSON envelope.
pub(crate) const CHAT_ENGINE_EVENT_FIELD: &str = "event";
pub(crate) const CHAT_ENGINE_EVENT_FORMAT_VERSION: u64 = 1;
pub(crate) const USAGE_LOG_EVENT_KIND: &str = "usage-log";
pub(crate) const PROVIDER_ACCOUNT_FAILURE_EVENT_KIND: &str = "provider-account-failure";
pub(crate) const PROVIDER_ACCOUNT_DISABLE_EVENT_KIND: &str = "provider-account-disable";
pub(crate) const PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND: &str = "provider-account-exhausted";

/// An event: its id stays the same on every append of it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatEngineEventEnvelope<Payload> {
    pub(crate) id: String,
    pub(crate) format_version: u64,
    pub(crate) kind: &'static str,
    pub(crate) payload: Payload,
}
