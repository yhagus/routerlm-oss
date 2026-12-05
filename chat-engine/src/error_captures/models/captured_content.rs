use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::libs::models::js_json::to_js_json;

const REDACTED: &str = "[REDACTED]";
const MAX_CAPTURED_BODY_BYTES: usize = 256 * 1024;
const BYTES_PER_KB: usize = 1024;
const CREDENTIAL_HEADERS: [&str; 5] = [
    "authorization",
    "proxy-authorization",
    "x-api-key",
    "cookie",
    "set-cookie",
];
const PROMPT_FIELDS: [&str; 5] = ["messages", "input", "system", "instructions", "prompt"];

pub(crate) fn captured_request_headers(
    headers: &[(String, String)],
    secrets: &[String],
) -> Map<String, Value> {
    headers
        .iter()
        .map(|(name, value)| {
            (
                name.clone(),
                Value::String(captured_header(name, value, secrets)),
            )
        })
        .collect()
}

pub(crate) fn captured_headers(
    headers: &BTreeMap<String, String>,
    secrets: &[String],
) -> BTreeMap<String, String> {
    headers
        .iter()
        .map(|(name, value)| (name.clone(), captured_header(name, value, secrets)))
        .collect()
}

fn captured_header(name: &str, value: &str, secrets: &[String]) -> String {
    if CREDENTIAL_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
        REDACTED.to_owned()
    } else {
        without_secrets(value, secrets)
    }
}

pub(crate) fn captured_body(body: &str, secrets: &[String]) -> String {
    let redacted = without_secrets(body, secrets);
    if redacted.len() <= MAX_CAPTURED_BODY_BYTES {
        return redacted;
    }
    let mut end = MAX_CAPTURED_BODY_BYTES;
    while end > 0 && !redacted.is_char_boundary(end) {
        end -= 1;
    }
    format!(
        "{}\n[truncated: {} bytes in total, {} KB kept]",
        &redacted[..end],
        redacted.len(),
        MAX_CAPTURED_BODY_BYTES / BYTES_PER_KB
    )
}

pub(crate) fn captured_request_body(body: Option<&Value>, captures_prompts: bool) -> String {
    let Some(body) = body else {
        return String::new();
    };
    if captures_prompts {
        return to_js_json(body);
    }
    let Value::Object(fields) = body else {
        return to_js_json(body);
    };
    let mut kept = fields.clone();
    for field in PROMPT_FIELDS {
        if let Some(value) = kept.get_mut(field) {
            match value {
                Value::Array(items) => items.clear(),
                Value::String(text) => text.clear(),
                _ => {}
            }
        }
    }
    to_js_json(&Value::Object(kept))
}

fn without_secrets(text: &str, secrets: &[String]) -> String {
    secrets
        .iter()
        .filter(|secret| !secret.is_empty())
        .fold(text.to_owned(), |redacted, secret| {
            redacted.replace(secret.as_str(), REDACTED)
        })
}
