//! Holds the engine's current snapshot and keeps it fresh, like Nest's
//! `SnapshotService` (`src/snapshot/providers/snapshot.service.ts`): it
//! reloads on start, on every announce from the queue worker and on an
//! interval, and keeps the last good snapshot when a reload fails.

use std::sync::Arc;
use std::time::Duration;

use arc_swap::ArcSwapOption;
use futures_util::StreamExt as _;
use tokio::sync::Mutex;
use tokio::time::MissedTickBehavior;
use tokio_util::sync::CancellationToken;

use crate::redis::providers::redis_connection::RedisConnection;
use crate::snapshot::models::load_snapshot::load_snapshot;
use crate::snapshot::models::snapshot::PublishedSnapshot;

/// The channel the queue worker announces a new snapshot on. Any message
/// triggers a reload; its body is not read.
pub(crate) const SNAPSHOT_PUBLISHED_CHANNEL: &str = "routerlm:chat-engine:snapshot-published";

const FIRST_RESUBSCRIBE_DELAY: Duration = Duration::from_millis(100);
const MAX_RESUBSCRIBE_DELAY: Duration = Duration::from_secs(5);

pub(crate) struct SnapshotService {
    redis: Arc<RedisConnection>,
    snapshot: ArcSwapOption<PublishedSnapshot>,
    /// Runs one reload at a time, so an older read never replaces a newer one.
    reloading: Mutex<()>,
}

impl SnapshotService {
    pub(crate) fn new(redis: Arc<RedisConnection>) -> Self {
        Self {
            redis,
            snapshot: ArcSwapOption::empty(),
            reloading: Mutex::new(()),
        }
    }

    /// The snapshot held now, or `None` before the first successful load.
    /// Lock-free: request handlers call it on every request.
    pub(crate) fn current(&self) -> Option<Arc<PublishedSnapshot>> {
        self.snapshot.load_full()
    }

    /// Reloads on start and then every `interval`, until `shutdown`.
    pub(crate) async fn reload_on_interval(&self, interval: Duration, shutdown: CancellationToken) {
        let mut ticks = tokio::time::interval(interval);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        // The first tick completes at once: that is the load on start.
        while shutdown.run_until_cancelled(ticks.tick()).await.is_some() {
            self.reload().await;
        }
    }

    /// Reloads on every message on the announce channel, until `shutdown`.
    /// Subscribes again after the connection drops, and reloads after each
    /// subscribe to catch announces missed while it was down.
    pub(crate) async fn reload_on_announce(&self, shutdown: CancellationToken) {
        let mut retry_delay = FIRST_RESUBSCRIBE_DELAY;
        loop {
            let subscribed = shutdown
                .run_until_cancelled(self.redis.create_subscriber(SNAPSHOT_PUBLISHED_CHANNEL))
                .await;
            match subscribed {
                None => return,
                Some(Ok(mut announces)) => {
                    tracing::info!("subscribed to {SNAPSHOT_PUBLISHED_CHANNEL}");
                    retry_delay = FIRST_RESUBSCRIBE_DELAY;
                    self.reload().await;
                    loop {
                        match shutdown.run_until_cancelled(announces.next()).await {
                            None => return,
                            Some(Some(_announce)) => self.reload().await,
                            Some(None) => break,
                        }
                    }
                    tracing::warn!(
                        "lost the subscription to {SNAPSHOT_PUBLISHED_CHANNEL}; subscribing again"
                    );
                }
                Some(Err(error)) => {
                    tracing::warn!("not subscribed to {SNAPSHOT_PUBLISHED_CHANNEL}: {error}");
                }
            }
            if shutdown
                .run_until_cancelled(tokio::time::sleep(retry_delay))
                .await
                .is_none()
            {
                return;
            }
            retry_delay = (retry_delay * 2).min(MAX_RESUBSCRIBE_DELAY);
        }
    }

    async fn reload(&self) {
        let _one_at_a_time = self.reloading.lock().await;
        match load_snapshot(self.redis.client()).await {
            Ok(loaded) => {
                tracing::debug!(
                    format_version = loaded.format_version,
                    published_at = %loaded.published_at,
                    "snapshot loaded"
                );
                let previous = self.snapshot.swap(Some(Arc::new(loaded)));
                if previous.is_none() {
                    tracing::info!("holding a snapshot; ready");
                }
            }
            Err(error) => {
                tracing::warn!("snapshot reload failed; keeping the previous one: {error}");
            }
        }
    }
}
