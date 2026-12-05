//! The credential of a Provider Account, the engine's side of
//! `src/upstream/providers/provider-account-credentials.ts`.
//!
//! An API key is decrypted from the snapshot. An OAuth Login's token comes
//! from Nest's internal API, which keeps the stored login, the refresh lock
//! and the disable on a refused refresh. The engine keeps a token until
//! Nest's refresh margin before it expires, so a login Nest would refresh for
//! being near its end is never served from the engine's copy.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde_json::Value;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use uuid::Uuid;

use crate::chat_engine::providers::chat_engine_internal_api::{
    ChatEngineInternalApi, OauthLoginToken, OauthLoginTokenError,
};
use crate::snapshot::models::snapshot::{ProviderAccountCredentialSource, SnapshotProviderAccount};
use crate::upstream::models::provider_account_credential::ProviderAccountCredential;
use crate::upstream::providers::provider_key_cipher::ProviderKeyCipher;

/// `MIN_REFRESH_MARGIN_MS` of `needsRefresh`: Nest refreshes a login with
/// less left than this.
const MIN_REFRESH_MARGIN: Duration = Duration::from_secs(300);
/// The Codex identity header Nest fills with a fresh UUID on every read.
const CODEX_SESSION_ID_HEADER: &str = "session-id";

/// Why no credential could be read.
pub(crate) enum CredentialError {
    /// `OauthLoginRefusedError`: the auth host refused the login, and Nest
    /// disabled the account.
    LoginRefused(String),
    /// `CredentialUnavailableError`: the login cannot be used for now.
    Unavailable(String),
    /// A fault of the gateway: the stored key cannot be decrypted.
    Internal(String),
}

/// A token and the instant the engine stops using it.
struct KeptLogin {
    credential: ProviderAccountCredential,
    kept_until: OffsetDateTime,
}

pub(crate) struct ProviderAccountCredentials {
    cipher: Arc<ProviderKeyCipher>,
    internal_api: Arc<ChatEngineInternalApi>,
    /// By Provider Account id.
    kept_logins: Mutex<HashMap<String, KeptLogin>>,
}

impl ProviderAccountCredentials {
    pub(crate) fn new(
        cipher: Arc<ProviderKeyCipher>,
        internal_api: Arc<ChatEngineInternalApi>,
    ) -> Self {
        Self {
            cipher,
            internal_api,
            kept_logins: Mutex::new(HashMap::new()),
        }
    }

    /// `credentialOf`.
    pub(crate) async fn credential_of(
        &self,
        account: &SnapshotProviderAccount,
    ) -> Result<ProviderAccountCredential, CredentialError> {
        let ProviderAccountCredentialSource::ApiKey { encrypted_key } = &account.credential else {
            if let Some(kept) = self.kept_login(&account.id) {
                return Ok(with_fresh_session_id(kept));
            }
            return self.read_login(&account.id, None).await;
        };
        self.cipher
            .decrypt(encrypted_key)
            .map(ProviderAccountCredential::api_key)
            .map_err(|error| CredentialError::Internal(error.to_string()))
    }

    /// `credentialAfterRejection`: Nest refreshes the login unless another
    /// caller already replaced the `rejected` token.
    pub(crate) async fn credential_after_rejection(
        &self,
        provider_account_id: &str,
        rejected: &ProviderAccountCredential,
    ) -> Result<ProviderAccountCredential, CredentialError> {
        self.forget_login(provider_account_id);
        self.read_login(provider_account_id, Some(&rejected.secret))
            .await
    }

    async fn read_login(
        &self,
        provider_account_id: &str,
        rejected_access_token: Option<&str>,
    ) -> Result<ProviderAccountCredential, CredentialError> {
        let read = self
            .internal_api
            .oauth_login_token(provider_account_id, rejected_access_token)
            .await;
        let token = match read {
            Ok(token) => token,
            Err(OauthLoginTokenError::Refused(message)) => {
                self.forget_login(provider_account_id);
                return Err(CredentialError::LoginRefused(message));
            }
            Err(other) => return Err(CredentialError::Unavailable(other.to_string())),
        };
        let kept_until = OffsetDateTime::parse(&token.expires_at, &Rfc3339)
            .ok()
            .map(|expires_at| expires_at - MIN_REFRESH_MARGIN);
        let credential = credential_of_token(token);
        if let Some(kept_until) = kept_until {
            self.kept_logins
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .insert(
                    provider_account_id.to_owned(),
                    KeptLogin {
                        credential: credential.clone(),
                        kept_until,
                    },
                );
        }
        Ok(credential)
    }

    fn kept_login(&self, provider_account_id: &str) -> Option<ProviderAccountCredential> {
        let mut kept_logins = self
            .kept_logins
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let kept = kept_logins.get(provider_account_id)?;
        if OffsetDateTime::now_utc() < kept.kept_until {
            return Some(kept.credential.clone());
        }
        kept_logins.remove(provider_account_id);
        None
    }

    fn forget_login(&self, provider_account_id: &str) {
        self.kept_logins
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(provider_account_id);
    }
}

fn credential_of_token(token: OauthLoginToken) -> ProviderAccountCredential {
    ProviderAccountCredential {
        secret: token.access_token,
        identity_headers: token
            .identity_headers
            .into_iter()
            .filter_map(|(name, value)| match value {
                Value::String(value) => Some((name, value)),
                _ => None,
            })
            .collect(),
        prompt_cache_key_header_names: token.prompt_cache_key_header_names,
    }
}

/// A kept Codex login gets a new `session-id`, as Nest sends one per Attempt.
fn with_fresh_session_id(mut credential: ProviderAccountCredential) -> ProviderAccountCredential {
    for (name, value) in &mut credential.identity_headers {
        if name == CODEX_SESSION_ID_HEADER {
            *value = Uuid::new_v4().to_string();
        }
    }
    credential
}
