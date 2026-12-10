use std::sync::Arc;
use std::time::Duration;

use crate::api_keys::models::api_key::{ApiKeyPrincipal, allowance_for_model};
use crate::inference::models::concurrency_slot::{SlotHolder, SlotWait, SlotWaitFailure};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::providers::attempt_runner::AnswerError;
use crate::inference::providers::concurrency_slots::{ConcurrencySlots, HeldSlot};
use crate::libs::providers::redis_throttler_storage::RedisThrottlerStorage;
use crate::snapshot::models::snapshot::{SnapshotModelAllowance, SpendLimitMode};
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

    pub(crate) async fn wait_for_slots(
        &self,
        principal: &ApiKeyPrincipal,
        allowance: Option<&SnapshotModelAllowance>,
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
    ) -> Result<Vec<HeldSlot>, AnswerError> {
        let mut held = Vec::new();
        if let Some(allowance) = allowance {
            held.push(
                self.take_slot(SlotHolder::of_model_allowance(allowance), wait, meter)
                    .await?,
            );
        }
        held.push(
            self.take_slot(SlotHolder::of_api_key(principal), wait, meter)
                .await?,
        );
        Ok(held)
    }

    pub(crate) async fn assert_within_cap_spend_limit(
        &self,
        principal: &ApiKeyPrincipal,
    ) -> Result<(), AnswerError> {
        if principal.spend_limit_mode != SpendLimitMode::Cap {
            return Ok(());
        }
        self.assert_within_spend_limit(principal).await
    }

    pub(crate) async fn admit_for_resolved_model<'a>(
        &self,
        principal: &'a ApiKeyPrincipal,
        model_id: Option<&str>,
        meter: &mut UsageMeter,
    ) -> Result<Option<&'a SnapshotModelAllowance>, AnswerError> {
        let allowance = model_id.and_then(|id| allowance_for_model(principal, id));
        if principal.spend_limit_mode == SpendLimitMode::Cap {
            if let Some(found) = allowance {
                meter.model_allowance_resolved(found.id.clone(), found.label.clone());
                self.assert_within_model_allowance_spend_limit(found)
                    .await?;
                self.assert_within_model_allowance_request_rate(found)
                    .await?;
            }
            return Ok(allowance);
        }
        if let Some(found) = allowance
            && self.has_allowance_spend_room(found).await?
        {
            meter.model_allowance_resolved(found.id.clone(), found.label.clone());
            self.assert_within_model_allowance_request_rate(found)
                .await?;
            return Ok(Some(found));
        }
        self.assert_within_spend_limit(principal).await?;
        Ok(None)
    }

    async fn has_allowance_spend_room(
        &self,
        allowance: &SnapshotModelAllowance,
    ) -> Result<bool, AnswerError> {
        if allowance.spend_limit.is_none() {
            return Ok(true);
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
        Ok(!is_reached)
    }

    pub(crate) async fn assert_within_spend_limit(
        &self,
        principal: &ApiKeyPrincipal,
    ) -> Result<(), AnswerError> {
        if principal.spend_limit.is_none() {
            return Ok(());
        }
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
        Ok(())
    }

    pub(crate) async fn assert_within_request_rate(
        &self,
        principal: &ApiKeyPrincipal,
    ) -> Result<(), AnswerError> {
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

    pub(crate) async fn assert_within_model_allowance_request_rate(
        &self,
        allowance: &SnapshotModelAllowance,
    ) -> Result<(), AnswerError> {
        if self.is_past_model_allowance_request_rate(allowance).await {
            return Err(AnswerError::Gateway(
                GatewayError::client_for_model_allowance(
                    GatewayErrorCode::ModelAllowanceRequestRateExceeded,
                    "This Model Allowance has taken more requests this minute than its Request Rate allows",
                    allowance.id.clone(),
                ),
            ));
        }
        Ok(())
    }

    async fn take_slot(
        &self,
        holder: SlotHolder,
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
    ) -> Result<HeldSlot, AnswerError> {
        match self.slots.take_first_free(&[holder], wait, meter).await {
            Ok(taken) => Ok(taken.slot),
            Err(failure) => Err(AnswerError::from(failure)),
        }
    }

    async fn is_past_request_rate(&self, principal: &ApiKeyPrincipal) -> bool {
        let Some(request_rate) = principal.request_rate else {
            return false;
        };
        self.increment_request_rate(
            &format!("{}:{request_rate}", principal.api_key_id),
            request_rate,
        )
        .await
    }

    async fn is_past_model_allowance_request_rate(
        &self,
        allowance: &SnapshotModelAllowance,
    ) -> bool {
        let Some(request_rate) = allowance.request_rate else {
            return false;
        };
        self.increment_request_rate(&format!("{}:{request_rate}", allowance.id), request_rate)
            .await
    }

    async fn increment_request_rate(&self, key: &str, request_rate: u64) -> bool {
        self.throttler
            .increment(
                key,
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
