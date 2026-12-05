use serde::Serialize;
use uuid::Uuid;

use crate::chat_engine::models::chat_engine_events::{
    PROVIDER_ACCOUNT_DISABLE_EVENT_KIND, PROVIDER_ACCOUNT_EXHAUSTED_EVENT_KIND,
    PROVIDER_ACCOUNT_FAILURE_EVENT_KIND,
};

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum DisableCause {
    RefusedKey,
    RepeatedRefusals,
    SignInAgain,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderAccountFailurePayload {
    pub(crate) provider_account_id: String,
    pub(crate) last_error: String,
}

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
    Failure(ProviderAccountFailurePayload),
    Disable(ProviderAccountDisablePayload),
    Exhausted(ProviderAccountFailurePayload),
}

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

pub(crate) fn last_error_of(reason: &str, message: &str) -> String {
    format!("{reason}: {message}")
}
