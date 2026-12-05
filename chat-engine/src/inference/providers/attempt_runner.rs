//! Runs the Attempts of one request until one answers, the counterpart of
//! `src/inference/providers/attempt-runner.ts`: paths in order, each path's
//! serving Provider Accounts in priority order, at most five failures.
//!
//! Each Attempt holds a Concurrency Limit slot of its Provider Account. A
//! target whose account is at its limit is passed over; once every other
//! target was tried, the request waits in line at all of them at once and is
//! served by the first that frees.
//!
//! A Provider Account resting in Cooldown when the request begins, or one
//! that failed earlier in the request, is skipped. After a failed Attempt,
//! `after_failed_attempt` rests or marks the account in Redis at once and
//! leaves the PostgreSQL part to an event the queue worker runs.
//!
//! Each path's accounts come in Affinity order: the account the Conversation
//! is bound to first. A bound account at its limit is waited for during the
//! Affinity grace before the request is served elsewhere, and the answer
//! records where the binding goes next.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use crate::inference::models::affinity::{
    AffinityOwner, PathAffinity, accounts_in_affinity_order, affinity_after_answer,
    affinity_binding_of, has_shared_top_tier, path_affinity_of,
};
use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, exhaustion_error, gateway_error_for,
};
use crate::inference::models::concurrency_slot::{
    SlotHolder, SlotWait, SlotWaitAbandoned, SlotWaitFailure,
};
use crate::inference::models::destination::Destination;
use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::quota_exhausted_error::exhausted_until_of;
use crate::inference::models::route_selection::{
    AttemptPath, AttemptTarget, attempt_targets, serving_provider_accounts,
};
use crate::inference::models::service_tier::SentServiceTier;
use crate::inference::models::usage_meter::UsageMeter;
use crate::inference::providers::affinity_store::{AffinityStore, ChosenAffinity};
use crate::inference::providers::concurrency_slots::{ConcurrencySlots, HeldSlot};
use crate::inference::providers::upstream_client::AttemptError;
use crate::snapshot::models::snapshot::{ProviderAccountCredentialSource, SnapshotProviderAccount};
use crate::snapshot::providers::snapshot_service::SnapshotService;
use crate::upstream::models::provider_account_credential::ProviderAccountCredential;
use crate::upstream::models::provider_account_event::{
    DisableCause, ProviderAccountChange, ProviderAccountDisablePayload, ProviderAccountEvent,
    ProviderAccountFailurePayload, last_error_of,
};
use crate::upstream::providers::cooldown_store::{Cooldown, CooldownStore};
use crate::upstream::providers::provider_account_credentials::{
    CredentialError, ProviderAccountCredentials,
};
use crate::usage::jobs::usage_producer::UsageProducer;

/// `MAX_ATTEMPTS_PER_REQUEST`.
const MAX_ATTEMPTS_PER_REQUEST: usize = 5;
/// `DISABLING_REFUSAL_COUNT`: 403s in a row that disable a Provider Account.
const DISABLING_REFUSAL_COUNT: u64 = 3;
const HTTP_FORBIDDEN: u16 = 403;
const HTTP_UNAUTHORIZED: u16 = 401;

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
        prepared: &PreparedAttempt<Self::Request>,
        credential: &ProviderAccountCredential,
        meter: &mut UsageMeter,
    ) -> Result<Self::Answer, AttemptError>;
}

pub(crate) struct AttemptRunner {
    credentials: Arc<ProviderAccountCredentials>,
    slots: Arc<ConcurrencySlots>,
    cooldowns: Arc<CooldownStore>,
    affinities: Arc<AffinityStore>,
    snapshot: Arc<SnapshotService>,
    /// Hands over the Provider Account events of a request that leaves no
    /// Usage Log.
    usage: Arc<UsageProducer>,
}

/// Whose Conversation a request continues, for its Affinity.
pub(crate) struct AffinityRequest<'r> {
    pub(crate) owner: AffinityOwner,
    pub(crate) conversation_fingerprint: &'r str,
}

/// The first answer, the Attempt that gave it, and that Attempt's Provider
/// Account slot: a stream keeps it until the stream ends, a JSON answer gives
/// it back at once.
pub(crate) struct FirstAnswer<'s, Answer> {
    pub(crate) answer: Answer,
    pub(crate) target: AttemptTarget<'s>,
    pub(crate) provider_account_slot: HeldSlot,
}

/// `FallbackProgress`: the failed Attempts so far, the Provider Accounts to
/// skip (those resting when the request began, and those that failed), and
/// those an Attempt was sent to.
struct FallbackProgress {
    failures: Vec<AttemptFailedError>,
    skipped_account_ids: HashSet<String>,
    attempted_account_ids: HashSet<String>,
}

impl AttemptRunner {
    pub(crate) fn new(
        credentials: Arc<ProviderAccountCredentials>,
        slots: Arc<ConcurrencySlots>,
        cooldowns: Arc<CooldownStore>,
        affinities: Arc<AffinityStore>,
        snapshot: Arc<SnapshotService>,
        usage: Arc<UsageProducer>,
    ) -> Self {
        Self {
            credentials,
            slots,
            cooldowns,
            affinities,
            snapshot,
            usage,
        }
    }

    /// Where the Affinity an answer chose is written.
    pub(crate) fn affinities(&self) -> &AffinityStore {
        &self.affinities
    }

    /// Where a relayed stream that breaks off records its failure.
    pub(crate) fn cooldowns(&self) -> Arc<CooldownStore> {
        Arc::clone(&self.cooldowns)
    }

    /// `firstAnswer`: the first answer and the Attempt that gave it, or the
    /// error that sums up the failures.
    pub(crate) async fn answer<'s, Sender: AttemptSender>(
        &self,
        destination: &Destination<'s>,
        affinity_request: &AffinityRequest<'_>,
        meter: &mut UsageMeter,
        sender: &Sender,
        wait: &mut SlotWait<'_>,
    ) -> Result<FirstAnswer<'s, Sender::Answer>, AnswerError> {
        let paths = &destination.paths;
        let serving_account_ids: Vec<&str> = paths
            .iter()
            .flat_map(|path| {
                serving_provider_accounts(path)
                    .into_iter()
                    .map(|serving| serving.account.id.as_str())
            })
            .collect();
        let (cooldowns, affinities) = tokio::join!(
            self.cooldowns.recent_cooldowns(&serving_account_ids),
            self.path_affinities_of(paths, affinity_request),
        );
        let cooldown_causes: Vec<_> = serving_account_ids
            .iter()
            .map(|id| cooldowns.get(*id).and_then(|cooldown| cooldown.cause))
            .collect();
        let targets = attempt_targets(paths, |path| {
            accounts_in_affinity_order(path, affinities.get(&path.upstream_model.id))
        });
        let mut progress = FallbackProgress {
            failures: Vec::new(),
            skipped_account_ids: cooldowns.keys().cloned().collect(),
            attempted_account_ids: HashSet::new(),
        };
        let mut recorded_exhausted_account_ids: HashSet<String> = HashSet::new();
        let mut full_targets: Vec<AttemptTarget<'s>> = Vec::new();
        let mut full_account_ids: HashSet<String> = HashSet::new();
        for target in targets {
            if is_skipped(
                &target,
                &progress,
                &cooldowns,
                &mut recorded_exhausted_account_ids,
                meter,
            ) {
                continue;
            }
            if progress.failures.len() == MAX_ATTEMPTS_PER_REQUEST {
                break;
            }
            if wait.client_gone.is_cancelled() {
                return Err(AnswerError::ClientCancelled);
            }
            let account_id = &target.provider_account().id;
            let slot = if full_account_ids.contains(account_id) {
                None
            } else {
                self.slot_within_affinity_grace(&target, &affinities, wait, meter)
                    .await
                    .map_err(|SlotWaitAbandoned| self.abandoned(meter))?
            };
            let Some(slot) = slot else {
                full_account_ids.insert(account_id.clone());
                full_targets.push(target);
                continue;
            };
            if let Some((answer, provider_account_slot)) = self
                .fallback_attempt(&target, slot, meter, sender, &mut progress)
                .await?
            {
                record_affinity(&affinities, &target, &full_account_ids, &progress, meter);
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
            let taken = match self.slots.take_first_free(&holders, wait, meter).await {
                Ok(taken) => taken,
                Err(SlotWaitFailure::Abandoned) => return Err(self.abandoned(meter)),
                Err(failure) => return Err(failure.into()),
            };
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
                record_affinity(&affinities, &target, &full_account_ids, &progress, meter);
                return Ok(FirstAnswer {
                    answer,
                    target,
                    provider_account_slot,
                });
            }
        }
        Err(AnswerError::Gateway(exhaustion_error(
            &progress.failures,
            &cooldown_causes,
        )))
    }

    /// The client left while waiting for a slot: no Usage Log, so the
    /// Provider Account events go out alone.
    fn abandoned(&self, meter: &mut UsageMeter) -> AnswerError {
        self.usage
            .enqueue_provider_account_events(meter.take_provider_account_events());
        AnswerError::SlotWaitAbandoned
    }

    /// `slotWithinAffinityGrace`: a free slot, or, for the account the path
    /// is bound to, one that frees within the Affinity grace.
    async fn slot_within_affinity_grace(
        &self,
        target: &AttemptTarget<'_>,
        affinities: &HashMap<String, PathAffinity>,
        wait: &mut SlotWait<'_>,
        meter: &mut UsageMeter,
    ) -> Result<Option<HeldSlot>, SlotWaitAbandoned> {
        let holder = SlotHolder::of_provider_account(target);
        let slot = self.slots.take_if_free(&holder).await;
        let is_bound_account = affinities
            .get(&target.upstream_model.id)
            .is_some_and(|affinity| affinity.bound_account_id == target.provider_account().id);
        let grace_seconds = self
            .snapshot
            .current()
            .map_or(0, |published| published.snapshot.affinity_grace_seconds);
        if slot.is_some() || !is_bound_account || grace_seconds == 0 {
            return Ok(slot);
        }
        self.slots
            .take_within_grace(&holder, wait, meter, Duration::from_secs(grace_seconds))
            .await
    }

    /// `pathAffinitiesOf`: by Upstream Model id, each path's Affinity. Only
    /// bindings whose top tier has several accounts can have moved, so only
    /// those are read from Redis.
    async fn path_affinities_of(
        &self,
        paths: &[AttemptPath<'_>],
        affinity_request: &AffinityRequest<'_>,
    ) -> HashMap<String, PathAffinity> {
        let bindings: Vec<_> = paths
            .iter()
            .map(|path| {
                let binding = affinity_binding_of(
                    &affinity_request.owner,
                    path,
                    affinity_request.conversation_fingerprint,
                );
                (path, binding)
            })
            .collect();
        let movable: Vec<_> = bindings
            .iter()
            .filter(|(path, _)| has_shared_top_tier(path))
            .map(|(_, binding)| binding)
            .collect();
        let moved_account_ids = self.affinities.moved_account_ids(&movable).await;
        let mut affinities = HashMap::new();
        for (path, binding) in bindings {
            let moved_account_id = moved_account_ids.get(&binding.key).map(String::as_str);
            if let Some(affinity) = path_affinity_of(binding, path, moved_account_id) {
                affinities.insert(path.upstream_model.id.clone(), affinity);
            }
        }
        affinities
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
        progress
            .attempted_account_ids
            .insert(target.provider_account().id.clone());
        match self.attempt(target, meter, sender).await {
            Ok(answer) => {
                self.cooldowns
                    .reset_refusals_after_success(&target.provider_account().id)
                    .await;
                Ok(Some((answer, slot)))
            }
            Err(AttemptError::ClientCancelled) => Err(AnswerError::ClientCancelled),
            Err(AttemptError::Internal(message)) => Err(AnswerError::Internal(message)),
            Err(AttemptError::Failed(failure)) => {
                meter.attempt_failed(&failure);
                if failure.reason != AttemptFailureReason::NotInPlan {
                    progress
                        .skipped_account_ids
                        .insert(target.provider_account().id.clone());
                }
                after_failed_attempt(&self.cooldowns, &failure, target, meter).await;
                if failure.reason == AttemptFailureReason::BadRequest {
                    return Err(AnswerError::Gateway(gateway_error_for(&failure)));
                }
                progress.failures.push(failure);
                Ok(None)
            }
        }
    }

    /// `attemptHoldingSlot`: an OAuth Login the Provider answers 401 to is
    /// refreshed once and the Attempt sent again.
    async fn attempt<Sender: AttemptSender>(
        &self,
        target: &AttemptTarget<'_>,
        meter: &mut UsageMeter,
        sender: &Sender,
    ) -> Result<Sender::Answer, AttemptError> {
        let prepared = sender.prepare(target).map_err(AttemptError::Internal)?;
        let account = target.provider_account();
        meter.attempt_started(
            target,
            prepared.upstream_protocol,
            prepared.sent_service_tier.clone(),
        );
        let credential = self
            .credentials
            .credential_of(account)
            .await
            .map_err(as_attempt_failure)?;
        meter.credential_used(&credential.secret);
        let failure = match sender.send(target, &prepared, &credential, meter).await {
            Err(AttemptError::Failed(failure)) if is_rejected_oauth_login(&failure, account) => {
                failure
            }
            sent => return sent,
        };
        tracing::warn!(
            "The Provider answered 401 to the OAuth Login of Provider Account {}; \
             refreshing it and trying once more",
            account.id
        );
        meter.attempt_failed(&failure);
        meter.attempt_started(
            target,
            prepared.upstream_protocol,
            prepared.sent_service_tier.clone(),
        );
        let renewed = self
            .credentials
            .credential_after_rejection(&account.id, &credential)
            .await
            .map_err(as_attempt_failure)?;
        meter.credential_used(&renewed.secret);
        sender.send(target, &prepared, &renewed, meter).await
    }
}

fn is_rejected_oauth_login(
    failure: &AttemptFailedError,
    account: &SnapshotProviderAccount,
) -> bool {
    matches!(
        account.credential,
        ProviderAccountCredentialSource::OauthLogin
    ) && failure.upstream_status == Some(HTTP_UNAUTHORIZED)
}

/// `asAttemptFailure`: a refused login fails the Attempt as `unauthorized`,
/// one unavailable for now as `connection_error`.
fn as_attempt_failure(error: CredentialError) -> AttemptError {
    match error {
        CredentialError::LoginRefused(message) => AttemptError::Failed(AttemptFailedError::new(
            AttemptFailureReason::Unauthorized,
            message,
        )),
        CredentialError::Unavailable(message) => AttemptError::Failed(AttemptFailedError::new(
            AttemptFailureReason::ConnectionError,
            message,
        )),
        CredentialError::Internal(message) => AttemptError::Internal(message),
    }
}

/// `recordAffinity`: the Affinity the answer leaves, written once the Usage
/// Log is known.
fn record_affinity(
    affinities: &HashMap<String, PathAffinity>,
    target: &AttemptTarget<'_>,
    full_account_ids: &HashSet<String>,
    progress: &FallbackProgress,
    meter: &mut UsageMeter,
) {
    let Some(affinity) = affinities.get(&target.upstream_model.id) else {
        return;
    };
    let bound_account_id = &affinity.bound_account_id;
    let is_bound_account_only_full = full_account_ids.contains(bound_account_id)
        && !progress.attempted_account_ids.contains(bound_account_id);
    let choice = affinity_after_answer(
        affinity,
        &target.provider_account().id,
        is_bound_account_only_full,
    );
    meter.affinity_chosen(ChosenAffinity {
        binding: affinity.binding.clone(),
        choice,
    });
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

/// The `isSkipped` of `attemptTargets`, asked as each target comes up, so an
/// account that failed earlier in the request is skipped too. An account
/// resting as Exhausted is recorded once as an Attempt skipped for it.
fn is_skipped(
    target: &AttemptTarget<'_>,
    progress: &FallbackProgress,
    cooldowns: &HashMap<String, Cooldown>,
    recorded_exhausted_account_ids: &mut HashSet<String>,
    meter: &mut UsageMeter,
) -> bool {
    let account_id = &target.provider_account().id;
    if !progress.skipped_account_ids.contains(account_id) {
        return false;
    }
    let is_exhausted = cooldowns
        .get(account_id)
        .is_some_and(|cooldown| cooldown.cause == Some(AttemptFailureReason::Exhausted));
    if is_exhausted && recorded_exhausted_account_ids.insert(account_id.clone()) {
        meter.attempt_skipped_as_exhausted(target);
    }
    true
}

/// `afterFailedAttempt`: logs the failure, rests or marks the Provider
/// Account in Redis before the next Attempt, and leaves the account's
/// PostgreSQL change to an event appended once the client has its response
/// (`docs/chat-engine/events.md`).
pub(crate) async fn after_failed_attempt(
    cooldowns: &CooldownStore,
    failure: &AttemptFailedError,
    target: &AttemptTarget<'_>,
    meter: &mut UsageMeter,
) {
    let account = target.provider_account();
    let path = target.route.map_or_else(
        || format!("Upstream Model {} (direct)", target.upstream_model.id),
        |route| format!("Route {}", route.id),
    );
    let status = failure
        .upstream_status
        .map_or_else(|| "none".to_owned(), |status| status.to_string());
    tracing::warn!(
        "Attempt failed ({}, status {status}) on {path}, Provider Account {}: {}",
        failure.reason.as_str(),
        account.id,
        failure.message
    );
    let last_error = last_error_of(failure.reason.as_str(), &failure.message);
    let failure_payload = || ProviderAccountFailurePayload {
        provider_account_id: account.id.clone(),
        last_error: last_error.clone(),
    };
    let disable = |cause: DisableCause| {
        ProviderAccountChange::Disable(ProviderAccountDisablePayload {
            provider_account_id: account.id.clone(),
            cause,
            upstream_status: failure.upstream_status,
            last_error: last_error.clone(),
        })
    };
    let change = match failure.reason {
        AttemptFailureReason::BadRequest | AttemptFailureReason::NotInPlan => return,
        AttemptFailureReason::Unauthorized if failure.upstream_status == Some(HTTP_FORBIDDEN) => {
            let refusal_count = cooldowns.count_refusal(&account.id).await;
            if refusal_count >= DISABLING_REFUSAL_COUNT {
                cooldowns.reset_refusals(&account.id).await;
                disable(DisableCause::RepeatedRefusals)
            } else {
                cooldowns
                    .start_cooldown(&account.id, failure.reason, failure.retry_after())
                    .await;
                ProviderAccountChange::Failure(failure_payload())
            }
        }
        AttemptFailureReason::Unauthorized => match account.credential {
            ProviderAccountCredentialSource::OauthLogin => disable(DisableCause::SignInAgain),
            ProviderAccountCredentialSource::ApiKey { .. } => disable(DisableCause::RefusedKey),
        },
        AttemptFailureReason::RateLimited
        | AttemptFailureReason::ServerError
        | AttemptFailureReason::Timeout
        | AttemptFailureReason::ConnectionError
        | AttemptFailureReason::StreamInterrupted => {
            cooldowns
                .start_cooldown(&account.id, failure.reason, failure.retry_after())
                .await;
            ProviderAccountChange::Failure(failure_payload())
        }
        AttemptFailureReason::Exhausted => {
            let until_ms = failure
                .upstream_response
                .as_ref()
                .and_then(|response| exhausted_until_of(&response.body));
            cooldowns.mark_exhausted(&account.id, until_ms).await;
            ProviderAccountChange::Exhausted(failure_payload())
        }
    };
    meter.provider_account_changed(ProviderAccountEvent::new(change));
}
