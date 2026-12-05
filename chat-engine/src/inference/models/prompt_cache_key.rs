//! The prompt cache key sent to Providers that take one, the counterpart of
//! `src/inference/models/prompt-cache-key.ts` and `conversation-fingerprint.ts`:
//! it follows the Conversation, not the API Key alone (ADR 0105).

use std::fmt::Write as _;

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use serde_json::{Map, Value, json};
use sha2::{Digest as _, Sha256};

use crate::inference::models::internal_format::{
    ImageSource, InferenceMessage, InferenceRequest, UserContentPart,
};
use crate::libs::models::js_json::to_js_json;

/// `promptCacheKey` for a request an API Key sent.
pub(crate) fn prompt_cache_key(
    api_key_id: &str,
    destination_id: &str,
    conversation_fingerprint: &str,
) -> String {
    let source = format!("api-key:{api_key_id}:{destination_id}:{conversation_fingerprint}");
    BASE64URL.encode(Sha256::digest(source.as_bytes()))
}

/// `conversationFingerprintOf`: a hash of what stays the same through a
/// Conversation (system prompt, tools, first user message).
pub(crate) fn conversation_fingerprint_of(request: &InferenceRequest) -> String {
    let system: Vec<Value> = request
        .system
        .iter()
        .map(|part| json!({ "type": "text", "text": part.text }))
        .collect();
    let tools: Vec<Value> = request
        .tools
        .iter()
        .map(|tool| {
            let mut written = Map::new();
            written.insert("name".to_owned(), json!(tool.name));
            if let Some(description) = &tool.description {
                written.insert("description".to_owned(), json!(description));
            }
            written.insert(
                "parameters".to_owned(),
                Value::Object(tool.parameters.clone()),
            );
            if let Some(strict) = tool.strict {
                written.insert("strict".to_owned(), json!(strict));
            }
            Value::Object(written)
        })
        .collect();
    let first_user_message = request.messages.iter().find_map(|message| match message {
        InferenceMessage::User { content } => {
            Some(Value::Array(content.iter().map(user_part_value).collect()))
        }
        _ => None,
    });
    let same_through_the_conversation = json!({
        "system": system,
        "tools": tools,
        "firstUserMessage": first_user_message,
    });
    let digest =
        Sha256::digest(to_js_json(&with_sorted_keys(&same_through_the_conversation)).as_bytes());
    let mut hex = String::with_capacity(digest.len() * 2);
    for byte in digest {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

fn user_part_value(part: &UserContentPart) -> Value {
    match part {
        UserContentPart::Text(text) => json!({ "type": "text", "text": text.text }),
        UserContentPart::Image { source, .. } => {
            let source = match source {
                ImageSource::Url { url } => json!({ "type": "url", "url": url }),
                ImageSource::Base64 { media_type, data } => {
                    json!({ "type": "base64", "mediaType": media_type, "data": data })
                }
            };
            json!({ "type": "image", "source": source })
        }
    }
}

/// `canonicalJsonOf`'s replacer: every object's keys sorted by UTF-16 code
/// units, as JavaScript compares strings.
fn with_sorted_keys(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(with_sorted_keys).collect()),
        Value::Object(object) => {
            let mut entries: Vec<(&String, &Value)> = object.iter().collect();
            entries.sort_by(|(left, _), (right, _)| left.encode_utf16().cmp(right.encode_utf16()));
            Value::Object(
                entries
                    .into_iter()
                    .map(|(key, nested)| (key.clone(), with_sorted_keys(nested)))
                    .collect(),
            )
        }
        other => other.clone(),
    }
}
