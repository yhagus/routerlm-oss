const RESPONSE_CACHE_KEY_PREFIX: &str = "routerlm:response-cache:";

pub(crate) fn response_cache_key_of(api_key_id: &str, entry_id: &str) -> String {
    format!("{RESPONSE_CACHE_KEY_PREFIX}{api_key_id}:{entry_id}")
}
