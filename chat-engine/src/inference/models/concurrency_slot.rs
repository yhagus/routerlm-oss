use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::route_selection::AttemptTarget;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotModelAllowance};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SlotHolderKind {
    ApiKey,
    ModelAllowance,
    ProviderAccount,
}

impl SlotHolderKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::ApiKey => "api-key",
            Self::ModelAllowance => "model-allowance",
            Self::ProviderAccount => "provider-account",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct SlotHolder {
    pub(crate) kind: SlotHolderKind,
    pub(crate) id: String,
    limit_at_start: Option<u64>,
    upstream_model_id: Option<String>,
}

impl SlotHolder {
    pub(crate) fn of_api_key(principal: &ApiKeyPrincipal) -> Self {
        Self {
            kind: SlotHolderKind::ApiKey,
            id: principal.api_key_id.clone(),
            limit_at_start: principal.concurrency_limit,
            upstream_model_id: None,
        }
    }

    pub(crate) fn of_model_allowance(allowance: &SnapshotModelAllowance) -> Self {
        Self {
            kind: SlotHolderKind::ModelAllowance,
            id: allowance.id.clone(),
            limit_at_start: allowance.concurrency_limit,
            upstream_model_id: None,
        }
    }

    pub(crate) fn of_provider_account(target: &AttemptTarget<'_>) -> Self {
        let account = target.provider_account();
        Self {
            kind: SlotHolderKind::ProviderAccount,
            id: account.id.clone(),
            limit_at_start: account.concurrency_limit,
            upstream_model_id: Some(target.upstream_model.id.clone()),
        }
    }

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
            SlotHolderKind::ModelAllowance => snapshot
                .api_keys_by_key_id
                .values()
                .flat_map(|api_key| api_key.model_allowances.iter())
                .find(|allowance| allowance.id == self.id)
                .map(|allowance| allowance.concurrency_limit),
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

    pub(crate) fn deadline(&mut self, budget: impl FnOnce() -> Duration) -> Instant {
        *self
            .deadline
            .get_or_insert_with(|| self.received + budget())
    }
}

#[derive(Debug)]
pub(crate) struct SlotWaitAbandoned;

#[derive(Debug)]
pub(crate) enum SlotWaitFailure {
    Abandoned,
    Exceeded(GatewayError),
}

pub(crate) fn slot_wait_exceeded_error(kind: SlotHolderKind) -> GatewayError {
    match kind {
        SlotHolderKind::ApiKey => GatewayError::client(
            GatewayErrorCode::ConcurrencyWaitExceeded,
            "This API Key had as many requests in flight as its Concurrency Limit allows for longer than the gateway waits",
        ),
        SlotHolderKind::ModelAllowance => GatewayError::client(
            GatewayErrorCode::ConcurrencyWaitExceeded,
            "This Model Allowance had as many requests in flight as its Concurrency Limit allows for longer than the gateway waits",
        ),
        SlotHolderKind::ProviderAccount => GatewayError::gateway(
            GatewayErrorCode::ConcurrencyWaitExceeded,
            "Every Provider Account that could serve this request was at its Concurrency Limit for longer than the gateway waits",
        ),
    }
}
