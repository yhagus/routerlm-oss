//! Instants as Nest writes and reads them: `Date.prototype.toISOString()`
//! (`2026-12-05T10:00:00.000Z`).

use time::format_description::well_known::Rfc3339;
use time::macros::format_description;
use time::{OffsetDateTime, UtcOffset};

/// `date.toISOString()`.
pub(crate) fn iso_string_of(instant: OffsetDateTime) -> String {
    let format =
        format_description!("[year]-[month]-[day]T[hour]:[minute]:[second].[subsecond digits:3]Z");
    instant
        .to_offset(UtcOffset::UTC)
        .format(&format)
        .unwrap_or_else(|_| instant.unix_timestamp().to_string())
}

/// Parses an ISO 8601 instant as the snapshot writes it.
pub(crate) fn parse_iso(text: &str) -> Result<OffsetDateTime, time::error::Parse> {
    OffsetDateTime::parse(text, &Rfc3339)
}
