//! What the queue worker writes to PostgreSQL after a failed Attempt: the
//! `provider-account-*` events of `docs/chat-engine/events.md`, the
//! background work of Nest's `AttemptRunner.afterFailedAttempt`.

use serde::Serialize;
use uuid::Uuid;

use crate::chat_engine::models::chat_engine_events::{
    PROVIDER_ACCOUNT_DISABLE_EVENT_KIND, PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
    PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
};

/// `DISABLE_CAUSES` (`src/upstream/models/disabled-reason.ts`): the worker
/// turns a cause into the reason text the dashboard shows.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum DisableCause {
    RefusedKey,
    RepeatedRefusals,
    SignInAgain,
}

/// The payload of a `provider-account-failure` or
/// `provider-account-exhausted` event.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderAccountFailurePayload {
    pub(crate) provider_account_id: String,
    pub(crate) last_error: String,
}

/// The payload of a `provider-account-disable` event.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderAccountDisablePayload {
    pub(crate) provider_account_id: String,
    pub(crate) cause: DisableCause,
    pub(crate) upstream_status: Option<u16>,
    pub(crate) last_error: String,
}

#[derive(Clone, Debug)]
pub(crate) enum ProviderAccountChange {
    /// `ProviderAccountHealth.recordFailure`.
    Failure(ProviderAccountFailurePayload),
    /// `ProviderAccountHealth.disable`.
    Disable(ProviderAccountDisablePayload),
    /// `recordFailure`, then `ReadProviderAccountQuotaCommand`.
    Exhausted(ProviderAccountFailurePayload),
}

/// One observed failure's event. Its id is drawn once, when the failure is
/// seen, so every append of it carries the same id and the worker applies it
/// once.
#[derive(Clone, Debug)]
pub(crate) struct ProviderAccountEvent {
    pub(crate) id: String,
    pub(crate) change: ProviderAccountChange,
}

impl ProviderAccountEvent {
    pub(crate) fn new(change: ProviderAccountChange) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            change,
        }
    }

    pub(crate) fn kind(&self) -> &'static str {
        match self.change {
            ProviderAccountChange::Failure(_) => PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
            ProviderAccountChange::Disable(_) => PROVIDER_ACCOUNT_DISABLE_EVENT_KIND,
            ProviderAccountChange::Exhausted(_) => PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
        }
    }
}

/// `lastError`, as Nest builds it: `<failure reason>: <failure message>`.
pub(crate) fn last_error_of(reason: &str, message: &str) -> String {
    format!("{reason}: {message}")
}
