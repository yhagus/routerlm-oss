use std::sync::Arc;
use std::time::Duration;

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::inference::models::concurrency_slot::{SlotHolder, SlotWait, SlotWaitFailure};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::providers::attempt_runner::AnswerError;
use crate::inference::providers::concurrency_slots::{ConcurrencySlots, HeldSlot};
use crate::libs::providers::redis_throttler_storage::RedisThrottlerStorage;
use crate::snapshot::models::snapshot::SnapshotModelAllowance;
use crate::spend_limits::providers::spend_limit_flags::SpendLimitFlags;

const REQUEST_RATE_THROTTLER: &str = "request-rate";
const REQUEST_RATE_WINDOW: Duration = Duration::from_secs(60);
const NO_BLOCK: Duration = Duration::ZERO;

pub(crate) struct CallerLimits {
    spend_limit_flags: SpendLimitFlags,
    throttler: RedisThrottlerStorage,
    slots: Arc<ConcurrencySlots>,
}

impl CallerLimits {
    pub(crate) fn new(
        spend_limit_flags: SpendLimitFlags,
        throttler: RedisThrottlerStorage,
        slots: Arc<ConcurrencySlots>,
    ) -> Self {
        Self {
            spend_limit_flags,
            throttler,
            slots,
        }
    }

    pub(crate) async fn assert_within_limits(
        &self,
        principal: &ApiKeyPrincipal,
    ) -> Result<(), AnswerError> {
        if principal.spend_limit.is_some() {
            let is_reached = self
                .spend_limit_flags
                .is_reached(&principal.api_key_id)
                .await
                .map_err(|error| {
                    AnswerError::Internal(format!(
                        "the Spend Limit of API Key {} could not be checked: {error}",
                        principal.api_key_id
                    ))
                })?;
            if is_reached {
                return Err(AnswerError::Gateway(GatewayError::client(
                    GatewayErrorCode::SpendLimitReached,
                    "This API Key has reached its Spend Limit",
                )));
            }
        }
        if self.is_past_request_rate(principal).await {
            return Err(AnswerError::Gateway(GatewayError::client(
                GatewayErrorCode::RequestRateExceeded,
                "This API Key has sent more requests this minute than its Request Rate allows",
            )));
        }
        Ok(())
    }

    pub(crate) async fn assert_within_model_allowance_spend_limit(
        &self,
        allowance: &SnapshotModelAllowance,
    ) -> Result<(), AnswerError> {
        if allowance.spend_limit.is_none() {
            return Ok(());
        }
        let is_reached = self
            .spend_limit_flags
            .is_model_allowance_reached(&allowance.id)
            .await
            .map_err(|error| {
                AnswerError::Internal(format!(
                    "the Spend Limit of Model Allowance {} could not be checked: {error}",
                    allowance.id
                ))
            })?;
        if is_reached {
            return Err(AnswerError::Gateway(
                GatewayError::client_for_model_allowance(
                    GatewayErrorCode::ModelAllowanceSpendLimitReached,
                    "This Model Allowance has reached its Spend Limit",
                    allowance.id.clone(),
                ),
            ));
        }
        Ok(())
    }

    pub(crate) async fn wait_for_slot(
        &self,
        principal: &ApiKeyPrincipal,
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
    ) -> Result<HeldSlot, AnswerError> {
        if principal.concurrency_limit.is_none() {
            return Ok(HeldSlot::uncounted());
        }
        let holders = [SlotHolder::of_api_key(principal)];
        match self.slots.take_first_free(&holders, wait, meter).await {
            Ok(taken) => Ok(taken.slot),
            Err(failure) => Err(AnswerError::from(failure)),
        }
    }

    async fn is_past_request_rate(&self, principal: &ApiKeyPrincipal) -> bool {
        let Some(request_rate) = principal.request_rate else {
            return false;
        };
        self.throttler
            .increment(
                &format!("{}:{request_rate}", principal.api_key_id),
                REQUEST_RATE_WINDOW,
                request_rate,
                NO_BLOCK,
                REQUEST_RATE_THROTTLER,
            )
            .await
            .is_blocked
    }
}

impl From<SlotWaitFailure> for AnswerError {
    fn from(failure: SlotWaitFailure) -> Self {
        match failure {
            SlotWaitFailure::Abandoned => Self::SlotWaitAbandoned,
            SlotWaitFailure::Exceeded(error) => Self::Gateway(error),
        }
    }
}
