//! Whether an API Key has reached its Spend Limit, the counterpart of
//! `isReached` in `src/spend-limits/providers/spend-limit-flags.ts`. The flag
//! Nest keeps in Redis answers on `0`; when it is missing or `1`, Nest's
//! internal API recomputes it from PostgreSQL, as Nest itself does.

use std::sync::Arc;

use redis::AsyncCommands as _;

use crate::chat_engine::providers::chat_engine_internal_api::{
    ChatEngineInternalApi, InternalApiError,
};
use crate::redis::providers::redis_connection::RedisConnection;

const FLAG_KEY_PREFIX: &str = "routerlm:spend-limit-reached:";
const NOT_REACHED: &str = "0";

pub(crate) struct SpendLimitFlags {
    redis: Arc<RedisConnection>,
    internal_api: Arc<ChatEngineInternalApi>,
}

impl SpendLimitFlags {
    pub(crate) fn new(
        redis: Arc<RedisConnection>,
        internal_api: Arc<ChatEngineInternalApi>,
    ) -> Self {
        Self {
            redis,
            internal_api,
        }
    }

    /// `isReached`. Fails when the flag had to be recomputed and Nest could
    /// not answer: the check is never skipped.
    pub(crate) async fn is_reached(&self, api_key_id: &str) -> Result<bool, InternalApiError> {
        if self.read_flag(api_key_id).await.as_deref() == Some(NOT_REACHED) {
            return Ok(false);
        }
        self.internal_api
            .recompute_spend_limit_flag(api_key_id)
            .await
    }

    /// The flag, or `None` when it is missing or Redis failed.
    async fn read_flag(&self, api_key_id: &str) -> Option<String> {
        self.redis
            .client()
            .get(format!("{FLAG_KEY_PREFIX}{api_key_id}"))
            .await
            .ok()
            .flatten()
    }
}
