//! The snapshot the queue worker publishes for the engine
//! (`docs/chat-engine/snapshot-format.md` on the Nest side).

use serde::Deserialize;

/// The only `formatVersion` this engine reads. A blob with another version
/// is refused and the engine keeps the snapshot it holds.
pub(crate) const SUPPORTED_FORMAT_VERSION: u64 = 1;

/// A published snapshot as stored under the snapshot key.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PublishedSnapshot {
    pub(crate) format_version: u64,
    /// When the worker published it (ISO 8601), as written.
    pub(crate) published_at: String,
    /// The serialized `Snapshot` (`src/snapshot/models/snapshot.ts`). Held
    /// untyped until its format is documented; the next ticket parses it.
    #[expect(dead_code, reason = "read by the chat routes once the format is typed")]
    pub(crate) snapshot: serde_json::Value,
}
