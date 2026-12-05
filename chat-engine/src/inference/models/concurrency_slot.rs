//! Who holds Concurrency Limit slots and how long a request waits for one,
//! the counterpart of `src/inference/models/concurrency-slot.ts`.

use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::route_selection::AttemptTarget;
use crate::snapshot::models::snapshot::Snapshot;

/// `SlotHolderKind`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SlotHolderKind {
    ApiKey,
    ProviderAccount,
}

impl SlotHolderKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::ApiKey => "api-key",
            Self::ProviderAccount => "provider-account",
        }
    }
}

/// `SlotHolder`: an API Key or a Provider Account with a Concurrency Limit.
/// Its limit is read from the current snapshot at each take, so a limit
/// changed while a request waits applies to it.
#[derive(Clone, Debug)]
pub(crate) struct SlotHolder {
    pub(crate) kind: SlotHolderKind,
    pub(crate) id: String,
    /// The limit when the request started, for a holder the current snapshot
    /// no longer lists.
    limit_at_start: Option<u64>,
    /// The Upstream Model a Provider Account was reached through.
    upstream_model_id: Option<String>,
}

impl SlotHolder {
    /// `apiKeySlotHolder`.
    pub(crate) fn of_api_key(principal: &ApiKeyPrincipal) -> Self {
        Self {
            kind: SlotHolderKind::ApiKey,
            id: principal.api_key_id.clone(),
            limit_at_start: principal.concurrency_limit,
            upstream_model_id: None,
        }
    }

    /// `providerAccountSlotHolder`.
    pub(crate) fn of_provider_account(target: &AttemptTarget<'_>) -> Self {
        let account = target.provider_account();
        Self {
            kind: SlotHolderKind::ProviderAccount,
            id: account.id.clone(),
            limit_at_start: account.concurrency_limit,
            upstream_model_id: Some(target.upstream_model.id.clone()),
        }
    }

    /// `currentLimit`: `None` when the holder has no Concurrency Limit.
    pub(crate) fn current_limit(&self, snapshot: Option<&Snapshot>) -> Option<u64> {
        let Some(snapshot) = snapshot else {
            return self.limit_at_start;
        };
        let current = match self.kind {
            SlotHolderKind::ApiKey => snapshot
                .api_keys_by_key_id
                .values()
                .find(|api_key| api_key.id == self.id)
                .map(|api_key| api_key.concurrency_limit),
            SlotHolderKind::ProviderAccount => self
                .upstream_model_id
                .as_ref()
                .and_then(|id| snapshot.upstream_models_by_id.get(id))
                .and_then(|upstream_model| {
                    upstream_model
                        .provider
                        .provider_accounts
                        .iter()
                        .find(|account| account.id == self.id)
                })
                .map(|account| account.concurrency_limit),
        };
        current.unwrap_or(self.limit_at_start)
    }
}

/// `SlotWait`: one request's wait for slots. Its deadline is set once, from
/// when the request arrived plus the wait budget read the first time it
/// waits, and holds for every slot the request waits for.
pub(crate) struct SlotWait<'a> {
    received: Instant,
    deadline: Option<Instant>,
    pub(crate) client_gone: &'a CancellationToken,
}

impl<'a> SlotWait<'a> {
    pub(crate) fn new(received: Instant, client_gone: &'a CancellationToken) -> Self {
        Self {
            received,
            deadline: None,
            client_gone,
        }
    }

    /// `deadline`: `budget` is read only the first time.
    pub(crate) fn deadline(&mut self, budget: impl FnOnce() -> Duration) -> Instant {
        *self
            .deadline
            .get_or_insert_with(|| self.received + budget())
    }
}

/// `SlotWaitAbandonedError`: the client went away while waiting in line.
#[derive(Debug)]
pub(crate) struct SlotWaitAbandoned;

/// Why a request got no slot.
#[derive(Debug)]
pub(crate) enum SlotWaitFailure {
    /// The client went away while waiting. Nest records no Usage Log for it.
    Abandoned,
    /// Still waiting when the wait budget ran out.
    Exceeded(GatewayError),
}

/// `slotWaitExceededError`.
pub(crate) fn slot_wait_exceeded_error(kind: SlotHolderKind) -> GatewayError {
    match kind {
        SlotHolderKind::ApiKey => GatewayError::client(
            GatewayErrorCode::ConcurrencyWaitExceeded,
            "This API Key had as many requests in flight as its Concurrency Limit allows for longer than the gateway waits",
        ),
        SlotHolderKind::ProviderAccount => GatewayError::gateway(
            GatewayErrorCode::ConcurrencyWaitExceeded,
            "Every Provider Account that could serve this request was at its Concurrency Limit for longer than the gateway waits",
        ),
    }
}
