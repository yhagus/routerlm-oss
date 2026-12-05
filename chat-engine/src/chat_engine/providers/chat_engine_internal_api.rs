//! The client of Nest's internal API (`docs/chat-engine/internal-api.md`):
//! the reads only PostgreSQL can answer. Served by the `inference` role at
//! `CHAT_ENGINE_INTERNAL_API_URL`, on the compose network only.
//!
//! Add an endpoint as a method here, next to its section in the doc.

use std::time::Duration;

use serde::Deserialize;
use thiserror::Error;
use url::Url;

const PATH_PREFIX: &str = "/internal/chat-engine";
/// How long one internal call may take, connection included.
const CALL_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Error)]
pub(crate) enum InternalApiError {
    #[error("the internal API could not be reached: {0}")]
    Unreachable(#[from] reqwest::Error),
    #[error("the internal API answered {status}")]
    Refused { status: u16 },
    #[error("the internal API answered an unreadable body: {0}")]
    UnreadableBody(#[from] serde_json::Error),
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
}
