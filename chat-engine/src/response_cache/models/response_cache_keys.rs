//! The Redis keys of Response Cache entries, the counterpart of
//! `src/response-cache/models/response-cache-keys.ts`.

const RESPONSE_CACHE_KEY_PREFIX: &str = "routerlm:response-cache:";

/// `responseCacheKeyOf`: entries live under their API Key, so Nest clears
/// one key's entries with a single pattern.
pub(crate) fn response_cache_key_of(api_key_id: &str, entry_id: &str) -> String {
    format!("{RESPONSE_CACHE_KEY_PREFIX}{api_key_id}:{entry_id}")
}
