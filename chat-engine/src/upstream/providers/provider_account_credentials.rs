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

const MIN_REFRESH_MARGIN: Duration = Duration::from_secs(300);
const CODEX_SESSION_ID_HEADER: &str = "session-id";

pub(crate) enum CredentialError {
    LoginRefused(String),
    Unavailable(String),
    Internal(String),
}

struct KeptLogin {
    credential: ProviderAccountCredential,
    kept_until: OffsetDateTime,
}

pub(crate) struct ProviderAccountCredentials {
    cipher: Arc<ProviderKeyCipher>,
    internal_api: Arc<ChatEngineInternalApi>,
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

fn with_fresh_session_id(mut credential: ProviderAccountCredential) -> ProviderAccountCredential {
    for (name, value) in &mut credential.identity_headers {
        if name == CODEX_SESSION_ID_HEADER {
            *value = Uuid::new_v4().to_string();
        }
    }
    credential
}
