//! Reads the published snapshot from Redis, as `load-snapshot.ts` reads it
//! from PostgreSQL on the Nest side.

use std::time::Duration;

use redis::aio::ConnectionManager;
use serde::Deserialize;
use thiserror::Error;

use crate::snapshot::models::published_snapshot::{
    PUBLISHED_SNAPSHOT_FORMAT_VERSION, PUBLISHED_SNAPSHOT_KEY, PublishedSnapshot,
    SerializedPublishedSnapshot,
};
use crate::snapshot::models::snapshot::{Snapshot, SnapshotShapeError};

/// Bounds one read, reconnect attempts included.
const READ_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Error)]
pub(crate) enum LoadSnapshotError {
    #[error("reading {PUBLISHED_SNAPSHOT_KEY} failed: {0}")]
    Read(#[from] redis::RedisError),
    #[error("reading {PUBLISHED_SNAPSHOT_KEY} timed out after {READ_TIMEOUT:?}")]
    TimedOut,
    #[error("{PUBLISHED_SNAPSHOT_KEY} is absent; the queue worker has not published a snapshot")]
    Absent,
    #[error("{PUBLISHED_SNAPSHOT_KEY} is not a snapshot blob: {0}")]
    Malformed(#[from] serde_json::Error),
    #[error(
        "{PUBLISHED_SNAPSHOT_KEY} has formatVersion {0}; this engine reads only {PUBLISHED_SNAPSHOT_FORMAT_VERSION}"
    )]
    UnknownFormatVersion(u64),
    #[error("{PUBLISHED_SNAPSHOT_KEY} does not hold together: {0}")]
    Inconsistent(#[from] SnapshotShapeError),
    #[error("parsing {PUBLISHED_SNAPSHOT_KEY} did not finish: {0}")]
    ParseInterrupted(#[from] tokio::task::JoinError),
}

/// Only the version, read first so a blob of an unknown version is refused
/// for its version rather than for a shape this engine does not know.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FormatVersionOnly {
    format_version: u64,
}

pub(crate) async fn load_snapshot(
    mut connection: ConnectionManager,
) -> Result<PublishedSnapshot, LoadSnapshotError> {
    let mut get = redis::cmd("GET");
    get.arg(PUBLISHED_SNAPSHOT_KEY);
    let read = get.query_async::<Option<Vec<u8>>>(&mut connection);
    let blob = tokio::time::timeout(READ_TIMEOUT, read)
        .await
        .map_err(|_elapsed| LoadSnapshotError::TimedOut)??
        .ok_or(LoadSnapshotError::Absent)?;
    // The blob grows with the dashboard's data; parse it off the runtime threads.
    tokio::task::spawn_blocking(move || parse(&blob)).await?
}

fn parse(blob: &[u8]) -> Result<PublishedSnapshot, LoadSnapshotError> {
    let FormatVersionOnly { format_version } = serde_json::from_slice(blob)?;
    if format_version != PUBLISHED_SNAPSHOT_FORMAT_VERSION {
        return Err(LoadSnapshotError::UnknownFormatVersion(format_version));
    }
    let serialized: SerializedPublishedSnapshot = serde_json::from_slice(blob)?;
    Ok(PublishedSnapshot {
        format_version: serialized.format_version,
        published_at: serialized.published_at,
        snapshot: Snapshot::try_from(serialized.snapshot)?,
    })
}
