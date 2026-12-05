//! Whether an upstream body carries one of a Provider's error codes, the
//! counterpart of `carriesProviderErrorCode` in
//! `src/inference/models/quota-exhausted-error.ts` (ADR 0054), and when an
//! Exhausted account's quota comes back.

use serde_json::{Map, Value};

use crate::snapshot::models::snapshot::ProviderErrorCode;

const NAMED_CODE_SEARCH_DEPTH: u32 = 4;
const MS_PER_SECOND: f64 = 1000.0;

/// `exhaustedUntilOf`: when the upstream says the quota comes back, from its
/// error's `resets_at` (Unix seconds), as Unix milliseconds.
pub(crate) fn exhausted_until_of(response_body: &str) -> Option<i64> {
    let Ok(Value::Object(body)) = serde_json::from_str::<Value>(response_body) else {
        return None;
    };
    let resets_at = body
        .get("error")
        .and_then(Value::as_object)
        .and_then(|error| error.get("resets_at"))
        .and_then(Value::as_f64)
        .filter(|resets_at| resets_at.is_finite())?;
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a finite number of milliseconds, cut to whole ones as a JS Date does"
    )]
    Some((resets_at * MS_PER_SECOND).trunc() as i64)
}

pub(crate) fn carries_provider_error_code(body: &str, error_codes: &[ProviderErrorCode]) -> bool {
    if error_codes.is_empty() {
        return false;
    }
    let Ok(Value::Object(body)) = serde_json::from_str::<Value>(body) else {
        return false;
    };
    let numeric_codes = numeric_error_codes_of(&body);
    let named_codes = named_error_codes_of(&body, NAMED_CODE_SEARCH_DEPTH);
    error_codes.iter().any(|code| match code {
        ProviderErrorCode::Number(number) => numeric_codes.contains(number),
        ProviderErrorCode::Name(name) => named_codes.contains(&name.as_str()),
    })
}

fn numeric_error_codes_of(body: &Map<String, Value>) -> Vec<f64> {
    let error = body.get("error").and_then(Value::as_object);
    let message = error
        .and_then(|error| error.get("message"))
        .and_then(Value::as_str);
    let mut candidates: Vec<Value> = [
        body.get("base_resp")
            .and_then(Value::as_object)
            .and_then(|base| base.get("status_code")),
        body.get("status_code"),
        body.get("code"),
    ]
    .into_iter()
    .flatten()
    .cloned()
    .collect();
    if let Some(code) = message.and_then(code_at_end_of) {
        candidates.push(Value::String(code));
    }
    let mut codes: Vec<f64> = candidates.iter().filter_map(number_of).collect();
    codes.extend(nested_numeric_codes_of(body, NAMED_CODE_SEARCH_DEPTH));
    codes
}

/// `Number(code)` for a number or a string; a string that is no number never
/// matches, as `NaN` matches nothing.
fn number_of(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) if text.trim().is_empty() => Some(0.0),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
}

fn nested_numeric_codes_of(body: &Map<String, Value>, depth: u32) -> Vec<f64> {
    let mut codes: Vec<f64> = body
        .get("code")
        .and_then(Value::as_f64)
        .into_iter()
        .collect();
    if depth > 1 {
        for nested in body.values().filter_map(Value::as_object) {
            codes.extend(nested_numeric_codes_of(nested, depth - 1));
        }
    }
    codes
}

fn named_error_codes_of(body: &Map<String, Value>, depth: u32) -> Vec<&str> {
    let mut names: Vec<&str> = ["code", "type"]
        .iter()
        .filter_map(|key| body.get(*key).and_then(Value::as_str))
        .collect();
    if depth > 1 {
        for nested in body.values().filter_map(Value::as_object) {
            names.extend(named_error_codes_of(nested, depth - 1));
        }
    }
    names
}

/// `CODE_AT_END_OF_MESSAGE`: a number in parentheses ending the message.
fn code_at_end_of(message: &str) -> Option<String> {
    let trimmed = message.trim_end();
    let inner = trimmed.strip_suffix(')')?;
    let open = inner.rfind('(')?;
    let digits = &inner[open + 1..];
    (!digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| digits.to_owned())
}
