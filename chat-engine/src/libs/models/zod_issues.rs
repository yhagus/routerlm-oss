//! Request validation that reports problems in the words and order zod 4 uses,
//! so a refused request carries the same `Invalid request: ...` message as
//! Nest's (`z.prettifyError`). Each check mirrors one zod schema; a check that
//! fails records an issue at its path and returns `None`.

use std::fmt::Write as _;

use serde_json::{Map, Value};

use crate::libs::models::js_json::js_number_text;

#[derive(Clone, Debug)]
pub(crate) enum PathSegment {
    Key(&'static str),
    Index(usize),
}

pub(crate) type Path = Vec<PathSegment>;

/// `path` with one more segment, for a nested check.
pub(crate) fn at(path: &[PathSegment], segment: PathSegment) -> Path {
    let mut nested = path.to_vec();
    nested.push(segment);
    nested
}

struct Issue {
    path: Path,
    message: String,
}

#[derive(Default)]
pub(crate) struct Issues {
    issues: Vec<Issue>,
}

impl Issues {
    pub(crate) fn is_empty(&self) -> bool {
        self.issues.is_empty()
    }

    pub(crate) fn add(&mut self, path: &[PathSegment], message: impl Into<String>) {
        self.issues.push(Issue {
            path: path.to_vec(),
            message: message.into(),
        });
    }

    /// `Invalid input: expected <expected>, received <type of value>`.
    pub(crate) fn invalid_type(
        &mut self,
        path: &[PathSegment],
        expected: &str,
        value: Option<&Value>,
    ) {
        self.add(
            path,
            format!(
                "Invalid input: expected {expected}, received {}",
                received_type(value)
            ),
        );
    }

    /// What `z.prettifyError` writes: one `✖ message` line per issue, with
    /// `→ at path` below it, issues ordered by path length.
    pub(crate) fn prettify(mut self) -> String {
        self.issues.sort_by_key(|issue| issue.path.len());
        let mut lines = Vec::with_capacity(self.issues.len());
        for issue in &self.issues {
            let mut line = format!("✖ {}", issue.message);
            if !issue.path.is_empty() {
                let _ = write!(line, "\n  → at {}", dot_path(&issue.path));
            }
            lines.push(line);
        }
        lines.join("\n")
    }
}

fn dot_path(path: &[PathSegment]) -> String {
    let mut written = String::new();
    for segment in path {
        match segment {
            PathSegment::Key(key) => {
                if !written.is_empty() {
                    written.push('.');
                }
                written.push_str(key);
            }
            PathSegment::Index(index) => {
                let _ = write!(written, "[{index}]");
            }
        }
    }
    written
}

/// How zod names the type of a value it did not expect.
pub(crate) fn received_type(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

/// `z.object(...)`: the value as an object.
pub(crate) fn object<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a Map<String, Value>> {
    match value {
        Some(Value::Object(object)) => Some(object),
        other => {
            issues.invalid_type(path, "object", other);
            None
        }
    }
}

/// `z.array(...)`: the value as an array.
pub(crate) fn array<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a Vec<Value>> {
    match value {
        Some(Value::Array(items)) => Some(items),
        other => {
            issues.invalid_type(path, "array", other);
            None
        }
    }
}

/// `z.string()`.
pub(crate) fn string<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a str> {
    match value {
        Some(Value::String(string)) => Some(string),
        other => {
            issues.invalid_type(path, "string", other);
            None
        }
    }
}

/// `z.string().min(1)`.
pub(crate) fn non_empty_string<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a str> {
    let string = string(value, path, issues)?;
    if string.is_empty() {
        issues.add(path, "Too small: expected string to have >=1 characters");
        return None;
    }
    Some(string)
}

/// `z.boolean()`.
pub(crate) fn boolean(
    value: Option<&Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<bool> {
    match value {
        Some(Value::Bool(flag)) => Some(*flag),
        other => {
            issues.invalid_type(path, "boolean", other);
            None
        }
    }
}

/// `z.number()`, optionally with `.min(min)` and `.max(max)`.
pub(crate) fn number(
    value: Option<&Value>,
    range: (Option<f64>, Option<f64>),
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<f64> {
    let Some(number) = value.and_then(Value::as_f64) else {
        issues.invalid_type(path, "number", value);
        return None;
    };
    let (min, max) = range;
    let mut is_valid = true;
    if let Some(min) = min
        && number < min
    {
        issues.add(
            path,
            format!("Too small: expected number to be >={}", js_number_text(min)),
        );
        is_valid = false;
    }
    if let Some(max) = max
        && number > max
    {
        issues.add(
            path,
            format!("Too big: expected number to be <={}", js_number_text(max)),
        );
        is_valid = false;
    }
    is_valid.then_some(number)
}

/// `z.int().positive()`.
pub(crate) fn positive_int(
    value: Option<&Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<f64> {
    let Some(number) = value.and_then(Value::as_f64) else {
        issues.invalid_type(path, "number", value);
        return None;
    };
    if number.fract() != 0.0 {
        issues.add(path, "Invalid input: expected int, received number");
        return None;
    }
    if number <= 0.0 {
        issues.add(path, "Too small: expected number to be >0");
        return None;
    }
    Some(number)
}

/// `z.enum(options)`: the matching option.
pub(crate) fn one_of<T: Copy>(
    value: Option<&Value>,
    options: &[(&'static str, T)],
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<T> {
    let found = value
        .and_then(Value::as_str)
        .and_then(|text| options.iter().find(|(name, _)| *name == text));
    if let Some((_, option)) = found {
        return Some(*option);
    }
    let names: Vec<String> = options
        .iter()
        .map(|(name, _)| format!("\"{name}\""))
        .collect();
    issues.add(
        path,
        format!("Invalid option: expected one of {}", names.join("|")),
    );
    None
}

/// `z.literal(expected)`.
pub(crate) fn literal(
    value: Option<&Value>,
    expected: &str,
    path: &[PathSegment],
    issues: &mut Issues,
) -> bool {
    if value.and_then(Value::as_str) == Some(expected) {
        return true;
    }
    issues.add(path, format!("Invalid input: expected \"{expected}\""));
    false
}

/// `z.record(z.string(), z.unknown())`: the value as an object.
pub(crate) fn record<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a Map<String, Value>> {
    match value {
        Some(Value::Object(object)) => Some(object),
        other => {
            issues.invalid_type(path, "record", other);
            None
        }
    }
}

/// The issue of a `z.union(...)` none of whose options matched.
pub(crate) fn invalid_union(path: &[PathSegment], issues: &mut Issues) {
    issues.add(path, "Invalid input");
}

/// The issue of a `z.discriminatedUnion(key, ...)` whose discriminator matched
/// no option.
pub(crate) fn invalid_discriminator(
    path: &[PathSegment],
    key: &'static str,
    options: &[&str],
    issues: &mut Issues,
) {
    let quoted: Vec<String> = options.iter().map(|option| format!("'{option}'")).collect();
    issues.add(
        &at(path, PathSegment::Key(key)),
        format!(
            "Invalid discriminator value. Expected {}",
            quoted.join(" | ")
        ),
    );
}

/// `.optional()`: absent is fine; anything else, `null` included, is checked.
pub(crate) fn optional<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None => Some(None),
        Some(value) => check(value).map(Some),
    }
}

/// `.nullish()`: absent and `null` are fine.
pub(crate) fn nullish<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None | Some(Value::Null) => Some(None),
        Some(value) => check(value).map(Some),
    }
}
