//! Cooldowns, Cooldown streaks, refusal counts and the Exhausted mark, the
//! counterpart of `src/upstream/providers/cooldown-store.ts`. The keys and
//! values are Nest's, written with plain commands, so a Provider Account
//! resting on one engine is skipped by the other (ADR 0114).
//!
//! Unlike Nest, the engine reads the Cooldowns from Redis on every request
//! instead of keeping a copy for up to a second: it is never staler than
//! Nest. It keeps only each account's last known refusal count, so a
//! successful Attempt deletes the count only when there may be one.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use time::OffsetDateTime;

use crate::inference::models::attempt_failure::AttemptFailureReason;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::upstream::models::cooldown::cooldown_duration_ms;

const COOLDOWN_KEY_PREFIX: &str = "routerlm:cooldown:";
const FAILURE_STREAK_KEY_PREFIX: &str = "routerlm:cooldown-streak:";
const FAILURE_STREAK_MEMORY_MS: u64 = 10 * 60_000;
const REFUSAL_COUNT_KEY_PREFIX: &str = "routerlm:refusal-count:";
const REFUSAL_COUNT_MEMORY_MS: u64 = 60 * 60_000;
const COOLDOWN_VALUE_SEPARATOR: char = ':';
const EXHAUSTED_CAUSE: &str = "exhausted";
/// `EXHAUSTED_UNTIL_READ_MS`: how long an Exhausted mark lasts when the
/// upstream names no reset time, long enough for the quota reading the
/// worker runs to set it properly.
const EXHAUSTED_UNTIL_READ_MS: i64 = 60_000;

/// `Cooldown`: until when an account rests, and why.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Cooldown {
    pub(crate) ends_at_ms: i64,
    pub(crate) cause: Option<AttemptFailureReason>,
}

pub(crate) struct CooldownStore {
    redis: Arc<RedisConnection>,
    known_refusal_counts: Mutex<HashMap<String, u64>>,
}

impl CooldownStore {
    pub(crate) fn new(redis: Arc<RedisConnection>) -> Self {
        Self {
            redis,
            known_refusal_counts: Mutex::new(HashMap::new()),
        }
    }

    /// `startCooldown`: one more failure in the streak, and a Cooldown as
    /// long as the streak and `retry_after` ask. A Redis failure is logged.
    pub(crate) async fn start_cooldown(
        &self,
        provider_account_id: &str,
        cause: AttemptFailureReason,
        retry_after: Option<&str>,
    ) {
        if let Err(error) = self
            .write_cooldown(provider_account_id, cause, retry_after)
            .await
        {
            tracing::warn!(
                "Cooldown not recorded for Provider Account {provider_account_id}: {error}"
            );
        }
    }

    async fn write_cooldown(
        &self,
        provider_account_id: &str,
        cause: AttemptFailureReason,
        retry_after: Option<&str>,
    ) -> redis::RedisResult<()> {
        let mut redis = self.redis.client();
        let streak_key = format!("{FAILURE_STREAK_KEY_PREFIX}{provider_account_id}");
        let failure_streak: u64 = redis::cmd("INCR")
            .arg(&streak_key)
            .query_async(&mut redis)
            .await?;
        let now = now_in_whole_ms();
        let duration_ms = cooldown_duration_ms(failure_streak, retry_after, now);
        let ends_at_ms =
            unix_ms_of(now).saturating_add(i64::try_from(duration_ms).unwrap_or(i64::MAX));
        redis::pipe()
            .atomic()
            .cmd("PEXPIRE")
            .arg(&streak_key)
            .arg(duration_ms + FAILURE_STREAK_MEMORY_MS)
            .ignore()
            .cmd("SET")
            .arg(format!("{COOLDOWN_KEY_PREFIX}{provider_account_id}"))
            .arg(format!(
                "{ends_at_ms}{COOLDOWN_VALUE_SEPARATOR}{}",
                cause.as_str()
            ))
            .arg("PX")
            .arg(duration_ms)
            .ignore()
            .query_async(&mut redis)
            .await
    }

    /// `countRefusal`: the account's refusals in a row, this one included;
    /// 0 when Redis could not count it.
    pub(crate) async fn count_refusal(&self, provider_account_id: &str) -> u64 {
        let key = format!("{REFUSAL_COUNT_KEY_PREFIX}{provider_account_id}");
        let mut redis = self.redis.client();
        let counted: redis::RedisResult<u64> = async {
            let refusal_count: u64 = redis::cmd("INCR").arg(&key).query_async(&mut redis).await?;
            redis::cmd("PEXPIRE")
                .arg(&key)
                .arg(REFUSAL_COUNT_MEMORY_MS)
                .query_async::<()>(&mut redis)
                .await?;
            Ok(refusal_count)
        }
        .await;
        match counted {
            Ok(refusal_count) => {
                self.know_refusal_count(provider_account_id, refusal_count);
                refusal_count
            }
            Err(error) => {
                tracing::warn!(
                    "Refusal not counted for Provider Account {provider_account_id}: {error}"
                );
                0
            }
        }
    }

    /// `resetRefusalsAfterSuccess`: skips Redis when the account is known to
    /// have no refusals.
    pub(crate) async fn reset_refusals_after_success(&self, provider_account_id: &str) {
        let known = self
            .known_refusal_counts
            .lock()
            .expect("no thread panics while holding the refusal counts")
            .get(provider_account_id)
            .copied();
        if known == Some(0) {
            return;
        }
        self.reset_refusals(provider_account_id).await;
    }

    /// `resetRefusals`.
    pub(crate) async fn reset_refusals(&self, provider_account_id: &str) {
        let deleted: redis::RedisResult<()> = redis::cmd("DEL")
            .arg(format!("{REFUSAL_COUNT_KEY_PREFIX}{provider_account_id}"))
            .query_async(&mut self.redis.client())
            .await;
        match deleted {
            Ok(()) => self.know_refusal_count(provider_account_id, 0),
            Err(error) => tracing::warn!(
                "Refusal count not reset for Provider Account {provider_account_id}: {error}"
            ),
        }
    }

    /// `MarkProviderAccountExhaustedCommand` and `markExhausted`: rests the
    /// account as Exhausted until `until_ms` (Unix milliseconds), or for a
    /// minute when the upstream named no time; nothing when that is not in
    /// the future.
    pub(crate) async fn mark_exhausted(&self, provider_account_id: &str, until_ms: Option<i64>) {
        let now_ms = unix_ms_of(OffsetDateTime::now_utc());
        let until_ms = until_ms.unwrap_or(now_ms + EXHAUSTED_UNTIL_READ_MS);
        let Ok(duration_ms) = u64::try_from(until_ms - now_ms) else {
            return;
        };
        if duration_ms == 0 {
            return;
        }
        let marked: redis::RedisResult<()> = redis::cmd("SET")
            .arg(format!("{COOLDOWN_KEY_PREFIX}{provider_account_id}"))
            .arg(format!(
                "{until_ms}{COOLDOWN_VALUE_SEPARATOR}{EXHAUSTED_CAUSE}"
            ))
            .arg("PX")
            .arg(duration_ms)
            .query_async(&mut self.redis.client())
            .await;
        if let Err(error) = marked {
            tracing::warn!(
                "Exhausted state not recorded for Provider Account {provider_account_id}: {error}"
            );
        }
    }

    /// `recentCooldowns`: the accounts among `provider_account_ids` resting
    /// now. Unknown when Redis fails: then none is treated as resting.
    pub(crate) async fn recent_cooldowns(
        &self,
        provider_account_ids: &[&str],
    ) -> HashMap<String, Cooldown> {
        let mut cooldowns = HashMap::new();
        if provider_account_ids.is_empty() {
            return cooldowns;
        }
        let keys: Vec<String> = provider_account_ids
            .iter()
            .map(|id| format!("{COOLDOWN_KEY_PREFIX}{id}"))
            .chain(
                provider_account_ids
                    .iter()
                    .map(|id| format!("{REFUSAL_COUNT_KEY_PREFIX}{id}")),
            )
            .collect();
        let read: redis::RedisResult<Vec<Option<String>>> = redis::cmd("MGET")
            .arg(&keys)
            .query_async(&mut self.redis.client())
            .await;
        let values = match read {
            Ok(values) => values,
            Err(error) => {
                tracing::warn!("Cooldown state unknown, treating none as cooling down: {error}");
                return cooldowns;
            }
        };
        let (cooldown_values, refusal_count_values) = values.split_at(provider_account_ids.len());
        let now_ms = unix_ms_of(OffsetDateTime::now_utc());
        for (index, id) in provider_account_ids.iter().enumerate() {
            let refusal_count = refusal_count_values
                .get(index)
                .and_then(Option::as_deref)
                .and_then(|count| count.parse().ok())
                .unwrap_or(0);
            self.know_refusal_count(id, refusal_count);
            let Some(value) = cooldown_values.get(index).and_then(Option::as_deref) else {
                continue;
            };
            let cooldown = cooldown_of(value);
            if cooldown.ends_at_ms > now_ms {
                cooldowns.insert((*id).to_owned(), cooldown);
            }
        }
        cooldowns
    }

    fn know_refusal_count(&self, provider_account_id: &str, refusal_count: u64) {
        self.known_refusal_counts
            .lock()
            .expect("no thread panics while holding the refusal counts")
            .insert(provider_account_id.to_owned(), refusal_count);
    }
}

/// `cooldownOf`: `<endsAt ms>:<cause>`; an unknown cause reads as none.
fn cooldown_of(value: &str) -> Cooldown {
    let mut parts = value.split(COOLDOWN_VALUE_SEPARATOR);
    let ends_at_ms = parts
        .next()
        .and_then(|ends_at| ends_at.parse().ok())
        .unwrap_or(0);
    Cooldown {
        ends_at_ms,
        cause: parts.next().and_then(AttemptFailureReason::of),
    }
}

/// Now, cut to the millisecond like `Date.now()`, so a Cooldown that ends at
/// a `Retry-After` date ends exactly then.
fn now_in_whole_ms() -> OffsetDateTime {
    let now = OffsetDateTime::now_utc();
    now.replace_nanosecond(u32::from(now.millisecond()) * 1_000_000)
        .expect("whole milliseconds are a valid nanosecond count")
}

fn unix_ms_of(instant: OffsetDateTime) -> i64 {
    i64::try_from(instant.unix_timestamp_nanos() / 1_000_000).unwrap_or(i64::MAX)
}
