use std::fmt::Write as _;

use serde_json::{Map, Value};

use crate::libs::models::js_json::js_number_text;

#[derive(Clone, Debug)]
pub(crate) enum PathSegment {
    Key(&'static str),
    Index(usize),
}

pub(crate) type Path = Vec<PathSegment>;

pub(crate) fn at(path: &[PathSegment], segment: PathSegment) -> Path {
    let mut nested = path.to_vec();
    nested.push(segment);
    nested
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum IssueEffect {
    AbortsParsing,
    LetsParsingContinue,
}

struct Issue {
    path: Path,
    message: String,
    effect: IssueEffect,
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
        self.push(path, message.into(), IssueEffect::AbortsParsing);
    }

    pub(crate) fn add_failed_check(&mut self, path: &[PathSegment], message: impl Into<String>) {
        self.push(path, message.into(), IssueEffect::LetsParsingContinue);
    }

    fn push(&mut self, path: &[PathSegment], message: String, effect: IssueEffect) {
        self.issues.push(Issue {
            path: path.to_vec(),
            message,
            effect,
        });
    }

    fn aborts_parsing(&self) -> bool {
        self.issues
            .iter()
            .any(|issue| issue.effect == IssueEffect::AbortsParsing)
    }

    fn append(&mut self, other: Issues) {
        self.issues.extend(other.issues);
    }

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

pub(crate) fn non_empty_string<'a>(
    value: Option<&'a Value>,
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<&'a str> {
    let string = string(value, path, issues)?;
    if string.is_empty() {
        issues.add_failed_check(path, "Too small: expected string to have >=1 characters");
        return None;
    }
    Some(string)
}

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
        issues.add_failed_check(
            path,
            format!("Too small: expected number to be >={}", js_number_text(min)),
        );
        is_valid = false;
    }
    if let Some(max) = max
        && number > max
    {
        issues.add_failed_check(
            path,
            format!("Too big: expected number to be <={}", js_number_text(max)),
        );
        is_valid = false;
    }
    is_valid.then_some(number)
}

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
        issues.add_failed_check(path, "Too small: expected number to be >0");
        return None;
    }
    Some(number)
}

pub(crate) fn one_of<T: Clone>(
    value: Option<&Value>,
    options: &[(&'static str, T)],
    path: &[PathSegment],
    issues: &mut Issues,
) -> Option<T> {
    let found = value
        .and_then(Value::as_str)
        .and_then(|text| options.iter().find(|(name, _)| *name == text));
    if let Some((_, option)) = found {
        return Some(option.clone());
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

pub(crate) fn invalid_union(path: &[PathSegment], issues: &mut Issues) {
    issues.add(path, "Invalid input");
}

pub(crate) fn array_of<T>(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
    item_check: impl Fn(&Value, &Path, &mut Issues) -> Option<T>,
) -> Option<Vec<T>> {
    let items = array(value, path, issues)?;
    let mut parsed = Vec::with_capacity(items.len());
    let mut is_valid = true;
    for (index, item) in items.iter().enumerate() {
        match item_check(item, &at(path, PathSegment::Index(index)), issues) {
            Some(item) => parsed.push(item),
            None => is_valid = false,
        }
    }
    is_valid.then_some(parsed)
}

#[derive(Default)]
pub(crate) struct Union {
    failed_options: Vec<Issues>,
}

impl Union {
    pub(crate) fn try_option<T>(
        &mut self,
        check: impl FnOnce(&mut Issues) -> Option<T>,
    ) -> Option<T> {
        let mut option_issues = Issues::default();
        let parsed = check(&mut option_issues);
        if option_issues.is_empty()
            && let Some(parsed) = parsed
        {
            return Some(parsed);
        }
        self.failed_options.push(option_issues);
        None
    }

    pub(crate) fn fail(self, path: &[PathSegment], issues: &mut Issues) {
        let mut only_continuing = self
            .failed_options
            .into_iter()
            .filter(|option| !option.is_empty() && !option.aborts_parsing());
        match (only_continuing.next(), only_continuing.next()) {
            (Some(option), None) => issues.append(option),
            _ => invalid_union(path, issues),
        }
    }
}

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

pub(crate) fn optional<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None => Some(None),
        Some(value) => check(value).map(Some),
    }
}

pub(crate) fn nullish<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None | Some(Value::Null) => Some(None),
        Some(value) => check(value).map(Some),
    }
}
