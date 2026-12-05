//! The snapshot the queue worker publishes for the engine, the counterpart of
//! `src/snapshot/models/published-snapshot.ts` and
//! `docs/chat-engine/snapshot-format.md`.

use serde::Deserialize;

use crate::snapshot::models::snapshot::{SerializedSnapshot, Snapshot};

/// The only `formatVersion` this engine reads. A blob with another version
/// is refused and the engine keeps the snapshot it holds.
pub(crate) const PUBLISHED_SNAPSHOT_FORMAT_VERSION: u64 = 1;

/// The Redis key the queue worker writes the snapshot to.
pub(crate) const PUBLISHED_SNAPSHOT_KEY: &str = "routerlm:chat-engine:snapshot";

/// The channel the queue worker announces a new snapshot on. Any message
/// triggers a reload; its body is not read.
pub(crate) const SNAPSHOT_PUBLISHED_CHANNEL: &str = "routerlm:chat-engine:snapshot-published";

/// A published snapshot, its routing data linked and indexed.
#[derive(Debug)]
pub(crate) struct PublishedSnapshot {
    pub(crate) format_version: u64,
    /// When the worker published it (ISO 8601), as written.
    pub(crate) published_at: String,
    pub(crate) snapshot: Snapshot,
}

/// A published snapshot as stored under the snapshot key.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SerializedPublishedSnapshot {
    pub(crate) format_version: u64,
    pub(crate) published_at: String,
    pub(crate) snapshot: SerializedSnapshot,
}
