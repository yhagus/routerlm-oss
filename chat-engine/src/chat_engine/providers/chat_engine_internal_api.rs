//! The client of Nest's internal API (`docs/chat-engine/internal-api.md`):
//! the reads only PostgreSQL can answer. Served by the `inference` role at
//! `CHAT_ENGINE_INTERNAL_API_URL`, on the compose network only.
//!
//! Add an endpoint as a method here, next to its section in the doc.

use std::time::Duration;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use thiserror::Error;
use url::Url;

const PATH_PREFIX: &str = "/internal/chat-engine";
/// How long one internal call may take, connection included.
const CALL_TIMEOUT: Duration = Duration::from_secs(10);
/// How long an OAuth Login token read may take: Nest waits up to 45 seconds
/// for another caller's refresh, then may refresh itself.
const OAUTH_LOGIN_TOKEN_TIMEOUT: Duration = Duration::from_secs(60);
const HTTP_NOT_FOUND: u16 = 404;
const HTTP_CONFLICT: u16 = 409;
const HTTP_SERVICE_UNAVAILABLE: u16 = 503;

#[derive(Debug, Error)]
pub(crate) enum InternalApiError {
    #[error("the internal API could not be reached: {0}")]
    Unreachable(#[from] reqwest::Error),
    #[error("the internal API answered {status}")]
    Refused { status: u16 },
    #[error("the internal API answered an unreadable body: {0}")]
    UnreadableBody(#[from] serde_json::Error),
}

/// Why no OAuth Login token was handed out.
#[derive(Debug, Error)]
pub(crate) enum OauthLoginTokenError {
    /// 404: the account is gone or holds an API key; the snapshot is stale.
    #[error("the Provider Account holds no OAuth Login")]
    NotAnOauthLogin,
    /// 409: the auth host refused the refresh, and Nest disabled the account.
    #[error("{0}")]
    Refused(String),
    /// 503: the login cannot be used for now.
    #[error("{0}")]
    Unavailable(String),
    #[error(transparent)]
    Call(#[from] InternalApiError),
}

/// The answer of the OAuth Login token endpoint. No `Debug`: it holds the
/// access token.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OauthLoginToken {
    pub(crate) access_token: String,
    pub(crate) expires_at: String,
    /// In the order Nest wrote them.
    pub(crate) identity_headers: Map<String, Value>,
    pub(crate) prompt_cache_key_header_names: Vec<String>,
}

/// Nest's default exception body: only its message is read.
#[derive(Deserialize)]
struct NestErrorBody {
    message: Option<Value>,
}

pub(crate) struct ChatEngineInternalApi {
    http: reqwest::Client,
    base_url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SpendLimitFlag {
    is_reached: bool,
}

impl ChatEngineInternalApi {
    pub(crate) fn new(base_url: &Url) -> reqwest::Result<Self> {
        let http = reqwest::Client::builder().timeout(CALL_TIMEOUT).build()?;
        Ok(Self {
            http,
            base_url: base_url.as_str().trim_end_matches('/').to_owned(),
        })
    }

    /// `POST /internal/chat-engine/api-keys/{apiKeyId}/spend-limit-flag`:
    /// recomputes the API Key's Spend Limit flag from PostgreSQL, writes it to
    /// Redis, and says whether the key has reached its Spend Limit.
    pub(crate) async fn recompute_spend_limit_flag(
        &self,
        api_key_id: &str,
    ) -> Result<bool, InternalApiError> {
        let url = format!(
            "{}{PATH_PREFIX}/api-keys/{api_key_id}/spend-limit-flag",
            self.base_url
        );
        let response = self.http.post(url).send().await?;
        let status = response.status();
        if !status.is_success() {
            return Err(InternalApiError::Refused {
                status: status.as_u16(),
            });
        }
        let flag: SpendLimitFlag = serde_json::from_slice(&response.bytes().await?)?;
        Ok(flag.is_reached)
    }

    /// `POST /internal/chat-engine/provider-accounts/{providerAccountId}/oauth-login-token`:
    /// the OAuth Login's current access token, refreshed by Nest when it needs
    /// to be, or forced past `rejected_access_token` after an upstream 401.
    pub(crate) async fn oauth_login_token(
        &self,
        provider_account_id: &str,
        rejected_access_token: Option<&str>,
    ) -> Result<OauthLoginToken, OauthLoginTokenError> {
        let url = format!(
            "{}{PATH_PREFIX}/provider-accounts/{provider_account_id}/oauth-login-token",
            self.base_url
        );
        let body = match rejected_access_token {
            Some(rejected) => json!({ "rejectedAccessToken": rejected }),
            None => json!({}),
        };
        let response = self
            .http
            .post(url)
            .timeout(OAUTH_LOGIN_TOKEN_TIMEOUT)
            .header("content-type", "application/json")
            .body(body.to_string())
            .send()
            .await
            .map_err(InternalApiError::from)?;
        let status = response.status().as_u16();
        let bytes = response.bytes().await.map_err(InternalApiError::from)?;
        match status {
            200..300 => Ok(serde_json::from_slice(&bytes).map_err(InternalApiError::from)?),
            HTTP_NOT_FOUND => Err(OauthLoginTokenError::NotAnOauthLogin),
            HTTP_CONFLICT => Err(OauthLoginTokenError::Refused(message_of(&bytes, status))),
            HTTP_SERVICE_UNAVAILABLE => Err(OauthLoginTokenError::Unavailable(message_of(
                &bytes, status,
            ))),
            _ => Err(InternalApiError::Refused { status }.into()),
        }
    }
}

/// The `message` of Nest's exception body, or the status when it has none.
fn message_of(body: &[u8], status: u16) -> String {
    let message = serde_json::from_slice::<NestErrorBody>(body)
        .ok()
        .and_then(|body| body.message);
    match message {
        Some(Value::String(message)) => message,
        Some(other) => other.to_string(),
        None => format!("the internal API answered {status}"),
    }
}
