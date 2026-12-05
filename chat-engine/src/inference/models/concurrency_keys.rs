use crate::inference::models::concurrency_slot::SlotHolder;

const CONCURRENCY_KEY_PREFIX: &str = "routerlm:concurrency:";
pub(crate) const TICKET_SEQUENCE_KEY: &str = "routerlm:concurrency:ticket-sequence";
pub(crate) const WAITING_REQUESTS_KEY: &str = "routerlm:concurrency:waiting-requests";
pub(crate) const WAITING_REQUEST_LEASES_KEY: &str = "routerlm:concurrency:waiting-request-leases";

pub(crate) struct SlotKeys {
    pub(crate) held: String,
    pub(crate) line: String,
    pub(crate) line_leases: String,
}

pub(crate) fn holder_key_of(holder: &SlotHolder) -> String {
    format!("{}:{}", holder.kind.as_str(), holder.id)
}

pub(crate) fn slot_keys_of(holder: &SlotHolder) -> SlotKeys {
    let prefix = format!("{CONCURRENCY_KEY_PREFIX}{}", holder_key_of(holder));
    SlotKeys {
        held: format!("{prefix}:held"),
        line: format!("{prefix}:line"),
        line_leases: format!("{prefix}:line-leases"),
    }
}
