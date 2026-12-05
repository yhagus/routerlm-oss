//! The id an upstream gives its answer, the counterpart of
//! `src/inference/models/upstream-request-id.ts`.

use std::collections::BTreeMap;

const UPSTREAM_REQUEST_ID_HEADERS: [&str; 2] = ["x-request-id", "request-id"];

pub(crate) fn upstream_request_id_of(headers: &BTreeMap<String, String>) -> Option<String> {
    UPSTREAM_REQUEST_ID_HEADERS
        .iter()
        .filter_map(|name| headers.get(*name))
        .find(|request_id| !request_id.is_empty())
        .cloned()
}
