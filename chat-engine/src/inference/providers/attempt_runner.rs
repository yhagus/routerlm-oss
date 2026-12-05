//! Runs the Attempts of one request until one answers, the counterpart of
//! `src/inference/providers/attempt-runner.ts`: paths in order, each path's
//! serving Provider Accounts in priority order, at most five failures.
//!
//! Extension points for the tickets that follow: Cooldown skips and Affinity
//! order go where targets are listed (`attempt_targets`), Concurrency Limit slots
//! around each Attempt in `answer`, and Provider Account health, Cooldowns and
//! exhausted quota reads in `after_failed_attempt`.

use std::sync::Arc;

use tokio_util::sync::CancellationToken;

use crate::inference::models::attempt_failure::{
    AttemptFailedError, AttemptFailureReason, exhaustion_error, gateway_error_for,
};
use crate::inference::models::destination::Destination;
use crate::inference::models::gateway_error::GatewayError;
use crate::inference::models::route_selection::{AttemptTarget, attempt_targets};
use crate::inference::models::service_tier::SentServiceTier;
use crate::inference::models::usage_meter::UsageMeter;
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
}

impl AttemptRunner {
    pub(crate) fn new(cipher: Arc<ProviderKeyCipher>) -> Self {
        Self { cipher }
    }

    /// `firstAnswer`: the first answer and the Attempt that gave it, or the
    /// error that sums up the failures.
    pub(crate) async fn answer<'s, Sender: AttemptSender>(
        &self,
        destination: &Destination<'s>,
        meter: &mut UsageMeter,
        sender: &Sender,
        client_gone: &CancellationToken,
    ) -> Result<(Sender::Answer, AttemptTarget<'s>), AnswerError> {
        let mut failures: Vec<AttemptFailedError> = Vec::new();
        for target in attempt_targets(&destination.paths) {
            if failures.len() == MAX_ATTEMPTS_PER_REQUEST {
                break;
            }
            if client_gone.is_cancelled() {
                return Err(AnswerError::ClientCancelled);
            }
            match self.attempt(&target, meter, sender).await {
                Ok(answer) => return Ok((answer, target)),
                Err(AttemptError::ClientCancelled) => return Err(AnswerError::ClientCancelled),
                Err(AttemptError::Internal(message)) => return Err(AnswerError::Internal(message)),
                Err(AttemptError::Failed(failure)) => {
                    meter.attempt_failed(&failure);
                    after_failed_attempt(&failure, &target);
                    if failure.reason == AttemptFailureReason::BadRequest {
                        return Err(AnswerError::Gateway(gateway_error_for(&failure)));
                    }
                    failures.push(failure);
                }
            }
        }
        Err(AnswerError::Gateway(exhaustion_error(&failures)))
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
