use serde::Deserialize;

use crate::snapshot::models::snapshot::{SerializedSnapshot, Snapshot};

pub(crate) const PUBLISHED_SNAPSHOT_FORMAT_VERSION: u64 = 1;

pub(crate) const PUBLISHED_SNAPSHOT_KEY: &str = "routerlm:chat-engine:snapshot";

pub(crate) const SNAPSHOT_PUBLISHED_CHANNEL: &str = "routerlm:chat-engine:snapshot-published";

#[derive(Debug)]
pub(crate) struct PublishedSnapshot {
    pub(crate) format_version: u64,
    pub(crate) published_at: String,
    pub(crate) snapshot: Snapshot,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SerializedPublishedSnapshot {
    pub(crate) format_version: u64,
    pub(crate) published_at: String,
    pub(crate) snapshot: SerializedSnapshot,
}
