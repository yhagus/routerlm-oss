//! Request counting windows in Redis, the counterpart of
//! `src/libs/providers/redis-throttler-storage.ts`. Nest and the engine count
//! with the same script and keys, so one window holds across both engines.

use std::sync::Arc;
use std::time::Duration;

use crate::redis::providers::redis_connection::RedisConnection;

const INCREMENT_SCRIPT: &str = include_str!("lua/redis_throttler_storage_increment.lua");
const THROTTLE_KEY_PREFIX: &str = "routerlm:throttle:";
const INCREMENT_SCRIPT_KEY_COUNT: u8 = 2;

/// What one counted hit found.
pub(crate) struct ThrottlerHit {
    pub(crate) is_blocked: bool,
}

/// A hit Redis could not count: never blocked.
const UNCOUNTED_HIT: ThrottlerHit = ThrottlerHit { is_blocked: false };

pub(crate) struct RedisThrottlerStorage {
    redis: Arc<RedisConnection>,
}

impl RedisThrottlerStorage {
    pub(crate) fn new(redis: Arc<RedisConnection>) -> Self {
        Self { redis }
    }

    /// `increment`: counts one hit on `key` in a window of `ttl`, blocked past
    /// `limit` hits. A `block_duration` of zero blocks until the window ends.
    /// When Redis fails the hit is not counted and never blocked.
    pub(crate) async fn increment(
        &self,
        key: &str,
        ttl: Duration,
        limit: u64,
        block_duration: Duration,
        throttler_name: &str,
    ) -> ThrottlerHit {
        let hits_key = format!("{THROTTLE_KEY_PREFIX}{throttler_name}:{key}");
        let reply: redis::RedisResult<(i64, i64, i64)> = redis::cmd("EVAL")
            .arg(INCREMENT_SCRIPT)
            .arg(INCREMENT_SCRIPT_KEY_COUNT)
            .arg(&hits_key)
            .arg(format!("{hits_key}:blocked"))
            .arg(ttl.as_millis().to_string())
            .arg(limit)
            .arg(block_duration.as_millis().to_string())
            .query_async(&mut self.redis.client())
            .await;
        match reply {
            Ok((_total_hits, _window_left, blocked_for)) => ThrottlerHit {
                is_blocked: blocked_for > 0,
            },
            Err(error) => {
                tracing::warn!("Request not counted, Redis failed: {error}");
                UNCOUNTED_HIT
            }
        }
    }
}
