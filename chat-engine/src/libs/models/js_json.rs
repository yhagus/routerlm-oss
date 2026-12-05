use serde_json::{Map, Number, Value};

const MAX_EXACT_INTEGER: u64 = 1 << 53;
const SMALLEST_PLAIN_MAGNITUDE: f64 = 1e-6;
const LARGEST_PLAIN_MAGNITUDE: f64 = 1e21;

pub(crate) fn to_js_json(value: &Value) -> String {
    let mut text = String::new();
    write_value(value, &mut text);
    text
}

pub(crate) fn js_number_text(number: f64) -> String {
    if number == 0.0 {
        return "0".to_owned();
    }
    let magnitude = number.abs();
    if (SMALLEST_PLAIN_MAGNITUDE..LARGEST_PLAIN_MAGNITUDE).contains(&magnitude) {
        return format!("{number}");
    }
    let scientific = format!("{number:e}");
    match scientific.split_once('e') {
        Some((mantissa, exponent)) if !exponent.starts_with('-') => {
            format!("{mantissa}e+{exponent}")
        }
        _ => scientific,
    }
}

fn write_value(value: &Value, text: &mut String) {
    match value {
        Value::Null => text.push_str("null"),
        Value::Bool(flag) => text.push_str(if *flag { "true" } else { "false" }),
        Value::Number(number) => text.push_str(&number_text(number)),
        Value::String(string) => write_string(string, text),
        Value::Array(items) => {
            text.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    text.push(',');
                }
                write_value(item, text);
            }
            text.push(']');
        }
        Value::Object(object) => write_object(object, text),
    }
}

fn write_object(object: &Map<String, Value>, text: &mut String) {
    let mut index_keys: Vec<(u32, &String, &Value)> = Vec::new();
    let mut other_keys: Vec<(&String, &Value)> = Vec::new();
    for (key, value) in object {
        match array_index_of(key) {
            Some(index) => index_keys.push((index, key, value)),
            None => other_keys.push((key, value)),
        }
    }
    index_keys.sort_by_key(|(index, _, _)| *index);
    let ordered = index_keys
        .into_iter()
        .map(|(_, key, value)| (key, value))
        .chain(other_keys);
    text.push('{');
    for (position, (key, value)) in ordered.enumerate() {
        if position > 0 {
            text.push(',');
        }
        write_string(key, text);
        text.push(':');
        write_value(value, text);
    }
    text.push('}');
}

fn array_index_of(key: &str) -> Option<u32> {
    let index: u32 = key.parse().ok()?;
    (index != u32::MAX && index.to_string() == key).then_some(index)
}

fn number_text(number: &Number) -> String {
    if let Some(unsigned) = number.as_u64()
        && unsigned <= MAX_EXACT_INTEGER
    {
        return unsigned.to_string();
    }
    if let Some(signed) = number.as_i64()
        && signed.unsigned_abs() <= MAX_EXACT_INTEGER
    {
        return signed.to_string();
    }
    js_number_text(number.as_f64().unwrap_or(f64::NAN))
}

fn write_string(string: &str, text: &mut String) {
    match serde_json::to_string(string) {
        Ok(escaped) => text.push_str(&escaped),
        Err(_) => text.push_str("\"\""),
    }
}

pub(crate) fn js_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_owned(),
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number
            .as_f64()
            .map_or_else(|| number.to_string(), js_number_text),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| match item {
                Value::Null => String::new(),
                item => js_string(Some(item)),
            })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".to_owned(),
        Some(other) => other.to_string(),
    }
}
