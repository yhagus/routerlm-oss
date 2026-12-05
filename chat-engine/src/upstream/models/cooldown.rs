//! How long a failing Provider Account rests, the counterpart of
//! `src/upstream/models/cooldown.ts`.

use time::OffsetDateTime;
use time::format_description::well_known::{Rfc2822, Rfc3339};

const FIRST_COOLDOWN_MS: u64 = 5_000;
const LONGEST_COOLDOWN_MS: u64 = 5 * 60_000;
const LONGEST_RETRY_AFTER_MS: u64 = 60 * 60_000;
const MS_PER_SECOND: u64 = 1000;

/// `cooldownDurationMs`: the Cooldown doubles with each failure in a row up
/// to five minutes, and stretches to a readable `Retry-After` up to an hour.
pub(crate) fn cooldown_duration_ms(
    failure_streak: u64,
    retry_after: Option<&str>,
    now: OffsetDateTime,
) -> u64 {
    let doublings = u32::try_from(failure_streak.saturating_sub(1)).unwrap_or(u32::MAX);
    let grown = 2_u64
        .checked_pow(doublings)
        .and_then(|factor| FIRST_COOLDOWN_MS.checked_mul(factor))
        .map_or(LONGEST_COOLDOWN_MS, |grown| grown.min(LONGEST_COOLDOWN_MS));
    let Some(requested) = retry_after.and_then(|retry_after| retry_after_ms(retry_after, now))
    else {
        return grown;
    };
    grown.max(requested.min(LONGEST_RETRY_AFTER_MS))
}

/// `retryAfterMs`: whole seconds, or an HTTP date (as `Date.parse` reads
/// it); `None` for anything else.
fn retry_after_ms(retry_after: &str, now: OffsetDateTime) -> Option<u64> {
    let trimmed = retry_after.trim();
    if !trimmed.is_empty() && trimmed.bytes().all(|byte| byte.is_ascii_digit()) {
        return Some(
            trimmed
                .parse::<u64>()
                .map_or(u64::MAX, |seconds| seconds.saturating_mul(MS_PER_SECOND)),
        );
    }
    let date = OffsetDateTime::parse(trimmed, &Rfc2822)
        .or_else(|_| OffsetDateTime::parse(trimmed, &Rfc3339))
        .ok()?;
    let remaining_ms = (date - now).whole_milliseconds().max(0);
    Some(u64::try_from(remaining_ms).unwrap_or(u64::MAX))
}
