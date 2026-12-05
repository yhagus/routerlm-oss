//! The Redis keys of Concurrency Limit slots, the counterpart of
//! `src/inference/models/concurrency-keys.ts`. Nest and the engine count the
//! same slots, so the keys must match.

use crate::inference::models::concurrency_slot::SlotHolder;

const CONCURRENCY_KEY_PREFIX: &str = "routerlm:concurrency:";
pub(crate) const TICKET_SEQUENCE_KEY: &str = "routerlm:concurrency:ticket-sequence";
pub(crate) const WAITING_REQUESTS_KEY: &str = "routerlm:concurrency:waiting-requests";
pub(crate) const WAITING_REQUEST_LEASES_KEY: &str = "routerlm:concurrency:waiting-request-leases";

/// One holder's sorted sets: tickets holding a slot, tickets in line, and the
/// leases of the tickets in line.
pub(crate) struct SlotKeys {
    pub(crate) held: String,
    pub(crate) line: String,
    pub(crate) line_leases: String,
}

/// `holderKeyOf`: `<kind>:<id>`, also what a freed slot announces.
pub(crate) fn holder_key_of(holder: &SlotHolder) -> String {
    format!("{}:{}", holder.kind.as_str(), holder.id)
}

/// `slotKeysOf`.
pub(crate) fn slot_keys_of(holder: &SlotHolder) -> SlotKeys {
    let prefix = format!("{CONCURRENCY_KEY_PREFIX}{}", holder_key_of(holder));
    SlotKeys {
        held: format!("{prefix}:held"),
        line: format!("{prefix}:line"),
        line_leases: format!("{prefix}:line-leases"),
    }
}
