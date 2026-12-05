//! Runs the Attempts of one request until one answers, the counterpart of
//! `src/inference/providers/attempt-runner.ts`: paths in order, each path's
//! serving Provider Accounts in priority order, at most five failures.
//!
//! Each Attempt holds a Concurrency Limit slot of its Provider Account. A
//! target whose account is at its limit is passed over; once every other
//! target was tried, the request waits in line at all of them at once and is
//! served by the first that frees.
//!
//! Extension points for the tickets that follow: Cooldown skips and Affinity
//! order go where targets are listed (`attempt_targets`), the Affinity grace
//! where a slot is taken without waiting (`take_if_free`), and Provider
//! Account health, Cooldowns and exhausted quota reads in
//! `after_failed_attempt`.

use std::collections::HashSet;
use std::sync::Arc;

use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, exhaustion_error, gateway_error_for,
};
use crate::inference::models::concurrency_slot::{SlotHolder, SlotWait};
use crate::inference::models::destination::Destination;
use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::route_selection::{AttemptTarget, attempt_targets};
use crate::inference::models::service_tier::SentServiceTier;
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::providers::concurrency_slots::{ConcurrencySlots, HeldSlot};
use crate::inference::providers::upstream_client::AttemptError;
use crate::snapshot::models::snapshot::{ProviderAccountCredentialSource, SnapshotProviderAccount};
use crate::upstream::providers::provider_key_cipher::ProviderKeyCipher;

/// `MAX_ATTEMPTS_PER_REQUEST`.
const MAX_ATTEMPTS_PER_REQUEST: usize = 5;

/// Why a request got no answer.
pub(crate) enum AnswerError {
    /// Answered to the client in its Protocol's error shape.
    Gateway(GatewayError),
    /// The client went away.
    ClientCancelled,
    /// The client went away while waiting for a Concurrency Limit slot: Nest
    /// records no Usage Log for it.
    SlotWaitAbandoned,
    /// A fault of the gateway itself: a 500.
    Internal(String),
}

/// `PreparedAttempt`: what is known about an Attempt before it is sent.
pub(crate) struct PreparedAttempt<Request> {
    pub(crate) upstream_protocol: &'static str,
    pub(crate) sent_service_tier: Option<SentServiceTier>,
    pub(crate) request: Request,
}

/// Writes and sends the Attempts of one request.
pub(crate) trait AttemptSender {
    type Request;
    type Answer;

    /// Fails, as a fault of the gateway, when no converter can write it.
    fn prepare(&self, target: &AttemptTarget<'_>)
    -> Result<PreparedAttempt<Self::Request>, String>;

    async fn send(
        &self,
        target: &AttemptTarget<'_>,
        prepared: PreparedAttempt<Self::Request>,
        provider_account_key: &str,
        meter: &mut UsageMeter,
    ) -> Result<Self::Answer, AttemptError>;
}

pub(crate) struct AttemptRunner {
    cipher: Arc<ProviderKeyCipher>,
    slots: Arc<ConcurrencySlots>,
}

/// The first answer, the Attempt that gave it, and that Attempt's Provider
/// Account slot: a stream keeps it until the stream ends, a JSON answer gives
/// it back at once.
pub(crate) struct FirstAnswer<'s, Answer> {
    pub(crate) answer: Answer,
    pub(crate) target: AttemptTarget<'s>,
    pub(crate) provider_account_slot: HeldSlot,
}

/// `FallbackProgress`: the failed Attempts so far, and the Provider Accounts
/// not to wait for again.
#[derive(Default)]
struct FallbackProgress {
    failures: Vec<AttemptFailedError>,
    skipped_account_ids: HashSet<String>,
}

impl AttemptRunner {
    pub(crate) fn new(cipher: Arc<ProviderKeyCipher>, slots: Arc<ConcurrencySlots>) -> Self {
        Self { cipher, slots }
    }

    /// `firstAnswer`: the first answer and the Attempt that gave it, or the
    /// error that sums up the failures.
    pub(crate) async fn answer<'s, Sender: AttemptSender>(
        &self,
        destination: &Destination<'s>,
        meter: &mut UsageMeter,
        sender: &Sender,
        wait: &mut SlotWait<'_>,
    ) -> Result<FirstAnswer<'s, Sender::Answer>, AnswerError> {
        let mut progress = FallbackProgress::default();
        let mut full_targets: Vec<AttemptTarget<'s>> = Vec::new();
        for target in attempt_targets(&destination.paths) {
            if progress.failures.len() == MAX_ATTEMPTS_PER_REQUEST {
                break;
            }
            if wait.client_gone.is_cancelled() {
                return Err(AnswerError::ClientCancelled);
            }
            let account_id = &target.provider_account().id;
            let is_known_full = full_targets
                .iter()
                .any(|full| &full.provider_account().id == account_id);
            let slot = if is_known_full {
                None
            } else {
                self.slots
                    .take_if_free(&SlotHolder::of_provider_account(&target))
                    .await
            };
            let Some(slot) = slot else {
                full_targets.push(target);
                continue;
            };
            if let Some((answer, provider_account_slot)) = self
                .fallback_attempt(&target, slot, meter, sender, &mut progress)
                .await?
            {
                return Ok(FirstAnswer {
                    answer,
                    target,
                    provider_account_slot,
                });
            }
        }
        while progress.failures.len() < MAX_ATTEMPTS_PER_REQUEST {
            let holders = waiting_holders_of(&full_targets, &progress);
            if holders.is_empty() {
                break;
            }
            let taken = self.slots.take_first_free(&holders, wait, meter).await?;
            let freed_account_id = &holders[taken.holder_index].id;
            let Some(index) = full_targets
                .iter()
                .position(|target| &target.provider_account().id == freed_account_id)
            else {
                break;
            };
            let target = full_targets.remove(index);
            if let Some((answer, provider_account_slot)) = self
                .fallback_attempt(&target, taken.slot, meter, sender, &mut progress)
                .await?
            {
                return Ok(FirstAnswer {
                    answer,
                    target,
                    provider_account_slot,
                });
            }
        }
        Err(AnswerError::Gateway(exhaustion_error(&progress.failures)))
    }

    /// `fallbackAttempt`: one Attempt holding `slot`. The answer keeps the
    /// slot; a failed Attempt gives it back, and `None` lets the next target
    /// answer.
    async fn fallback_attempt<Sender: AttemptSender>(
        &self,
        target: &AttemptTarget<'_>,
        slot: HeldSlot,
        meter: &mut UsageMeter,
        sender: &Sender,
        progress: &mut FallbackProgress,
    ) -> Result<Option<(Sender::Answer, HeldSlot)>, AnswerError> {
        match self.attempt(target, meter, sender).await {
            Ok(answer) => Ok(Some((answer, slot))),
            Err(AttemptError::ClientCancelled) => Err(AnswerError::ClientCancelled),
            Err(AttemptError::Internal(message)) => Err(AnswerError::Internal(message)),
            Err(AttemptError::Failed(failure)) => {
                meter.attempt_failed(&failure);
                if failure.reason != AttemptFailureReason::NotInPlan {
                    progress
                        .skipped_account_ids
                        .insert(target.provider_account().id.clone());
                }
                after_failed_attempt(&failure, target);
                if failure.reason == AttemptFailureReason::BadRequest {
                    return Err(AnswerError::Gateway(gateway_error_for(&failure)));
                }
                progress.failures.push(failure);
                Ok(None)
            }
        }
    }

    /// `attemptHoldingSlot`.
    async fn attempt<Sender: AttemptSender>(
        &self,
        target: &AttemptTarget<'_>,
        meter: &mut UsageMeter,
        sender: &Sender,
    ) -> Result<Sender::Answer, AttemptError> {
        let prepared = sender.prepare(target).map_err(AttemptError::Internal)?;
        meter.attempt_started(
            target,
            prepared.upstream_protocol,
            prepared.sent_service_tier.clone(),
        );
        let key = self.credential_of(target.provider_account())?;
        meter.credential_used(&key);
        sender.send(target, prepared, &key, meter).await
    }

    /// `credentialOf`: an API key decrypted from the snapshot. OAuth Logins
    /// need Nest's internal API (#125); until then their Attempts fail as a
    /// credential that cannot be read.
    fn credential_of(&self, account: &SnapshotProviderAccount) -> Result<String, AttemptError> {
        match &account.credential {
            ProviderAccountCredentialSource::ApiKey { encrypted_key } => self
                .cipher
                .decrypt(encrypted_key)
                .map_err(|error| AttemptError::Internal(error.to_string())),
            ProviderAccountCredentialSource::OauthLogin => {
                Err(AttemptError::Failed(AttemptFailedError::new(
                    AttemptFailureReason::ConnectionError,
                    "OAuth Login credentials are not served by the chat engine yet",
                )))
            }
        }
    }
}

/// `distinctSlotHolders` of the full targets whose accounts may still answer.
fn waiting_holders_of(
    full_targets: &[AttemptTarget<'_>],
    progress: &FallbackProgress,
) -> Vec<SlotHolder> {
    let mut holders: Vec<SlotHolder> = Vec::new();
    for target in full_targets {
        let account_id = &target.provider_account().id;
        let is_listed = holders.iter().any(|holder| &holder.id == account_id);
        if !is_listed && !progress.skipped_account_ids.contains(account_id) {
            holders.push(SlotHolder::of_provider_account(target));
        }
    }
    holders
}

/// `afterFailedAttempt`: logs the failure. Cooldowns, refusal counts, disables
/// and exhausted quota reads are events for the queue worker (#126).
pub(crate) fn after_failed_attempt(failure: &AttemptFailedError, target: &AttemptTarget<'_>) {
    let path = target.route.map_or_else(
        || format!("Upstream Model {} (direct)", target.upstream_model.id),
        |route| format!("Route {}", route.id),
    );
    let status = failure
        .upstream_status
        .map_or_else(|| "none".to_owned(), |status| status.to_string());
    tracing::warn!(
        "Attempt failed ({:?}, status {status}) on {path}, Provider Account {}: {}",
        failure.reason,
        target.provider_account().id,
        failure.message
    );
}
