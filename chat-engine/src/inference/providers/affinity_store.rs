//! Affinities in Redis, the counterpart of
//! `src/inference/providers/affinity-store.ts`: the same keys, value and
//! write script as Nest, so a Conversation stays on one Provider Account
//! whichever engine serves its turns.

use std::collections::HashMap;
use std::sync::Arc;

use time::OffsetDateTime;
use tokio_util::task::TaskTracker;

use crate::inference::models::affinity::{
    AffinityBinding, AffinityChoice, AffinityState, StoredAffinity, affinity_redis_key_of,
    prompt_cache_reading_of, stored_affinity_of,
};
use crate::inference::models::internal_format::TokenUsage;
use crate::libs::models::iso_date::iso_string_of;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::snapshot::providers::snapshot_service::SnapshotService;

const WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT: &str =
    include_str!("lua/affinity_store_write_adding_prompt_cache_counts.lua");
const WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT_KEY_COUNT: u8 = 1;
const SECONDS_PER_MINUTE: u64 = 60;
const MS_PER_SECOND: u64 = 1000;
/// The script's argument for a token count the upstream did not report.
const NOT_REPORTED: &str = "";

/// The Affinity an answer leaves: written once the Usage Log is known.
pub(crate) struct ChosenAffinity {
    pub(crate) binding: AffinityBinding,
    pub(crate) choice: AffinityChoice,
}

pub(crate) struct AffinityStore {
    redis: Arc<RedisConnection>,
    snapshot: Arc<SnapshotService>,
    tasks: TaskTracker,
}

impl AffinityStore {
    pub(crate) fn new(
        redis: Arc<RedisConnection>,
        snapshot: Arc<SnapshotService>,
        tasks: TaskTracker,
    ) -> Self {
        Self {
            redis,
            snapshot,
            tasks,
        }
    }

    /// `movedAccountIds`: binding key to the account a moved binding is on.
    /// Empty when Redis cannot answer: every binding goes home.
    pub(crate) async fn moved_account_ids(
        &self,
        bindings: &[&AffinityBinding],
    ) -> HashMap<String, String> {
        let mut moved_account_ids = HashMap::new();
        if bindings.is_empty() {
            return moved_account_ids;
        }
        let keys: Vec<String> = bindings
            .iter()
            .map(|binding| affinity_redis_key_of(&binding.key))
            .collect();
        let values: redis::RedisResult<Vec<Option<String>>> = redis::cmd("MGET")
            .arg(&keys)
            .query_async(&mut self.redis.client())
            .await;
        let values = match values {
            Ok(values) => values,
            Err(error) => {
                tracing::warn!("Affinity not read, using home Provider Accounts: {error}");
                return moved_account_ids;
            }
        };
        for (binding, value) in bindings.iter().zip(values) {
            if let Some(stored) = stored_affinity_of(value.as_deref())
                && stored.state == AffinityState::Moved
            {
                moved_account_ids.insert(binding.key.clone(), stored.provider_account_id);
            }
        }
        moved_account_ids
    }

    /// `record`: writes the Affinity in the background, adding the answer's
    /// prompt cache counts to the stored totals.
    pub(crate) fn record(&self, chosen: ChosenAffinity, usage: Option<TokenUsage>) {
        let idle_minutes = self
            .snapshot
            .current()
            .map_or(0, |published| published.snapshot.affinity_idle_minutes);
        let idle_ms = idle_minutes * SECONDS_PER_MINUTE * MS_PER_SECOND;
        let redis = Arc::clone(&self.redis);
        self.tasks.spawn(async move {
            write(&redis, &chosen, usage.as_ref(), idle_ms).await;
        });
    }
}

async fn write(
    redis: &RedisConnection,
    ChosenAffinity { binding, choice }: &ChosenAffinity,
    usage: Option<&TokenUsage>,
    idle_ms: u64,
) {
    let now = OffsetDateTime::now_utc();
    let idle = time::Duration::milliseconds(i64::try_from(idle_ms).unwrap_or(i64::MAX));
    let stored = StoredAffinity::new(
        binding,
        choice,
        iso_string_of(now),
        iso_string_of(now + idle),
    );
    let stored = match serde_json::to_string(&stored) {
        Ok(stored) => stored,
        Err(error) => {
            tracing::warn!("Affinity not recorded: {error}");
            return;
        }
    };
    let reading = prompt_cache_reading_of(usage);
    let input_tokens = reading.as_ref().map_or_else(
        || NOT_REPORTED.to_owned(),
        |reading| reading.input_tokens.to_string(),
    );
    let cache_read_tokens = reading
        .as_ref()
        .and_then(|reading| reading.cache_read_tokens)
        .map_or_else(|| NOT_REPORTED.to_owned(), |tokens| tokens.to_string());
    let written: redis::RedisResult<()> = redis::cmd("EVAL")
        .arg(WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT)
        .arg(WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT_KEY_COUNT)
        .arg(affinity_redis_key_of(&binding.key))
        .arg(stored)
        .arg(idle_ms)
        .arg(input_tokens)
        .arg(cache_read_tokens)
        .query_async(&mut redis.client())
        .await;
    if let Err(error) = written {
        tracing::warn!("Affinity not recorded: {error}");
    }
}
