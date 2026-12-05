//! What a request asks the Response Cache, the counterpart of
//! `src/response-cache/models/response-cache-question.ts`.
//!
//! The question's material is `JSON.stringify([clientProtocol, apiKeyId,
//! modelId, modelName, request])` of Nest's `InferenceRequest`, byte for byte:
//! it names the entry and derives its key, so an answer either engine kept is
//! found by the other. Keys appear in the order Nest's objects hold them: the
//! OpenAI chat parser's order, then the keys `applyParameterPolicy` adds.

use axum::http::HeaderMap;
use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, CacheMarker, FunctionTool, ImageSource, InferenceMessage,
    InferenceRequest, Reasoning, ResponseFormat, TextPart, ToolChoice, UserContentPart,
};
use crate::libs::models::js_json::to_js_json;

const CACHE_CONTROL: &str = "cache-control";
const NO_CACHE_DIRECTIVE: &str = "no-cache";

/// `ResponseCacheOutcome`, sent as `x-routerlm-response-cache`.
#[derive(Clone, Copy, Debug)]
pub(crate) enum ResponseCacheOutcome {
    Hit,
    Miss,
    Bypass,
}

impl ResponseCacheOutcome {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Hit => "hit",
            Self::Miss => "miss",
            Self::Bypass => "bypass",
        }
    }
}

/// `ResponseCacheQuestion`.
pub(crate) struct ResponseCacheQuestion {
    pub(crate) api_key_id: String,
    pub(crate) material: Vec<u8>,
}

/// `AskedRequest`: the request as the client sent it (`parsed`) and as it is
/// served under the Model's Parameter Policy (`policed`).
pub(crate) struct AskedRequest<'a> {
    pub(crate) client_protocol: &'static str,
    pub(crate) api_key_id: &'a str,
    pub(crate) model_id: &'a str,
    pub(crate) model_name: &'a str,
    pub(crate) parsed: &'a InferenceRequest,
    pub(crate) policed: &'a InferenceRequest,
}

/// `responseCacheQuestionOf`.
pub(crate) fn response_cache_question_of(asked: &AskedRequest<'_>) -> ResponseCacheQuestion {
    let serialized = to_js_json(&json!([
        asked.client_protocol,
        asked.api_key_id,
        asked.model_id,
        asked.model_name,
        request_json(asked.parsed, asked.policed),
    ]));
    ResponseCacheQuestion {
        api_key_id: asked.api_key_id.to_owned(),
        material: serialized.into_bytes(),
    }
}

/// `isLookupSkipped`: `Cache-Control: no-cache` asks for a fresh answer.
pub(crate) fn is_lookup_skipped(headers: &HeaderMap) -> bool {
    headers
        .get(CACHE_CONTROL)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value
                .split(',')
                .any(|directive| directive.trim().eq_ignore_ascii_case(NO_CACHE_DIRECTIVE))
        })
}

/// An optional key of `InferenceRequest`: whether the parser set it, and its
/// value once policed.
struct OptionalKey {
    name: &'static str,
    is_parsed: bool,
    policed: Option<Value>,
}

/// The policed request as Nest's object holds it. Only requests answered in
/// one body are asked, so `stream` is always `null`.
fn request_json(parsed: &InferenceRequest, policed: &InferenceRequest) -> Value {
    let mut object = Map::new();
    object.insert("model".to_owned(), json!(policed.model));
    object.insert("system".to_owned(), text_parts_json(&policed.system));
    object.insert(
        "messages".to_owned(),
        Value::Array(policed.messages.iter().map(message_json).collect()),
    );
    object.insert(
        "tools".to_owned(),
        Value::Array(policed.tools.iter().map(tool_json).collect()),
    );
    object.insert("stream".to_owned(), Value::Null);

    // In the order the OpenAI chat parser sets them.
    let parser_order = [
        OptionalKey {
            name: "toolChoice",
            is_parsed: parsed.tool_choice.is_some(),
            policed: policed.tool_choice.as_ref().map(tool_choice_json),
        },
        OptionalKey {
            name: "parallelToolCalls",
            is_parsed: parsed.parallel_tool_calls.is_some(),
            policed: policed.parallel_tool_calls.map(Value::Bool),
        },
        OptionalKey {
            name: "responseFormat",
            is_parsed: parsed.response_format.is_some(),
            policed: policed.response_format.as_ref().map(response_format_json),
        },
        OptionalKey {
            name: "reasoning",
            is_parsed: parsed.reasoning.is_some(),
            policed: policed.reasoning.as_ref().map(reasoning_json),
        },
        OptionalKey {
            name: "maxOutputTokens",
            is_parsed: parsed.max_output_tokens.is_some(),
            policed: policed.max_output_tokens.map(|tokens| json!(tokens)),
        },
        OptionalKey {
            name: "temperature",
            is_parsed: parsed.temperature.is_some(),
            policed: policed.temperature.map(|temperature| json!(temperature)),
        },
        OptionalKey {
            name: "topP",
            is_parsed: parsed.top_p.is_some(),
            policed: policed.top_p.map(|top_p| json!(top_p)),
        },
        OptionalKey {
            name: "stopSequences",
            is_parsed: parsed.stop_sequences.is_some(),
            policed: policed.stop_sequences.as_ref().map(|stops| json!(stops)),
        },
        OptionalKey {
            name: "promptCacheKey",
            is_parsed: parsed.prompt_cache_key.is_some(),
            policed: policed.prompt_cache_key.as_ref().map(|key| json!(key)),
        },
        OptionalKey {
            name: "serviceTier",
            is_parsed: parsed.service_tier.is_some(),
            policed: policed.service_tier.map(|tier| json!(tier.as_str())),
        },
    ];
    // In the order `applyParameterPolicy` adds the keys the client left out.
    let policy_order = [
        "temperature",
        "topP",
        "maxOutputTokens",
        "stopSequences",
        "serviceTier",
        "reasoning",
    ];
    for key in parser_order.iter().filter(|key| key.is_parsed) {
        if let Some(value) = &key.policed {
            object.insert(key.name.to_owned(), value.clone());
        }
    }
    for name in policy_order {
        let added = parser_order
            .iter()
            .find(|key| key.name == name && !key.is_parsed)
            .and_then(|key| key.policed.clone());
        if let Some(value) = added {
            object.insert(name.to_owned(), value);
        }
    }
    Value::Object(object)
}

/// Adds `cacheMarker` last, as a part's own keys come first. The OpenAI chat
/// client never sets one; a client Protocol that does must check its parser
/// writes the key in this place.
fn with_cache_marker(mut part: Value, cache_marker: Option<CacheMarker>) -> Value {
    if let (Some(marker), Value::Object(object)) = (cache_marker, &mut part) {
        let mut marker_json = Map::new();
        if let Some(ttl) = marker.ttl {
            marker_json.insert("ttl".to_owned(), json!(ttl.as_str()));
        }
        object.insert("cacheMarker".to_owned(), Value::Object(marker_json));
    }
    part
}

fn text_part_json(part: &TextPart) -> Value {
    with_cache_marker(
        json!({ "type": "text", "text": part.text }),
        part.cache_marker,
    )
}

fn text_parts_json(parts: &[TextPart]) -> Value {
    Value::Array(parts.iter().map(text_part_json).collect())
}

fn user_part_json(part: &UserContentPart) -> Value {
    match part {
        UserContentPart::Text(text) => text_part_json(text),
        UserContentPart::Image {
            source,
            cache_marker,
        } => {
            let source = match source {
                ImageSource::Url { url } => json!({ "type": "url", "url": url }),
                ImageSource::Base64 { media_type, data } => {
                    json!({ "type": "base64", "mediaType": media_type, "data": data })
                }
            };
            with_cache_marker(json!({ "type": "image", "source": source }), *cache_marker)
        }
    }
}

fn assistant_part_json(part: &AssistantContentPart) -> Value {
    match part {
        AssistantContentPart::Text(text) => text_part_json(text),
        AssistantContentPart::Reasoning { text, signature } => {
            let mut object = Map::new();
            object.insert("type".to_owned(), json!("reasoning"));
            object.insert("text".to_owned(), json!(text));
            if let Some(signature) = signature {
                object.insert("signature".to_owned(), json!(signature));
            }
            Value::Object(object)
        }
        AssistantContentPart::ToolCall(call) => json!({
            "type": "tool-call",
            "id": call.id,
            "name": call.name,
            "arguments": call.arguments,
        }),
    }
}

fn message_json(message: &InferenceMessage) -> Value {
    match message {
        InferenceMessage::User { content } => json!({
            "role": "user",
            "content": content.iter().map(user_part_json).collect::<Vec<_>>(),
        }),
        InferenceMessage::Assistant { content } => json!({
            "role": "assistant",
            "content": content.iter().map(assistant_part_json).collect::<Vec<_>>(),
        }),
        InferenceMessage::Tool {
            tool_call_id,
            content,
        } => json!({
            "role": "tool",
            "toolCallId": tool_call_id,
            "content": content.iter().map(user_part_json).collect::<Vec<_>>(),
        }),
    }
}

fn tool_json(tool: &FunctionTool) -> Value {
    let mut object = Map::new();
    object.insert("name".to_owned(), json!(tool.name));
    if let Some(description) = &tool.description {
        object.insert("description".to_owned(), json!(description));
    }
    object.insert(
        "parameters".to_owned(),
        Value::Object(tool.parameters.clone()),
    );
    if let Some(strict) = tool.strict {
        object.insert("strict".to_owned(), Value::Bool(strict));
    }
    with_cache_marker(Value::Object(object), tool.cache_marker)
}

fn tool_choice_json(choice: &ToolChoice) -> Value {
    match choice {
        ToolChoice::Auto => json!({ "type": "auto" }),
        ToolChoice::None => json!({ "type": "none" }),
        ToolChoice::Required => json!({ "type": "required" }),
        ToolChoice::Tool { name } => json!({ "type": "tool", "name": name }),
    }
}

fn response_format_json(format: &ResponseFormat) -> Value {
    match format {
        ResponseFormat::Text => json!({ "type": "text" }),
        ResponseFormat::JsonObject => json!({ "type": "json-object" }),
        ResponseFormat::JsonSchema {
            name,
            schema,
            strict,
        } => {
            let mut object = Map::new();
            object.insert("type".to_owned(), json!("json-schema"));
            object.insert("name".to_owned(), json!(name));
            object.insert("schema".to_owned(), Value::Object(schema.clone()));
            if let Some(strict) = strict {
                object.insert("strict".to_owned(), Value::Bool(*strict));
            }
            Value::Object(object)
        }
    }
}

fn reasoning_json(reasoning: &Reasoning) -> Value {
    let mut object = Map::new();
    if let Some(effort) = reasoning.effort {
        object.insert("effort".to_owned(), json!(effort.as_str()));
    }
    if let Some(budget_tokens) = reasoning.budget_tokens {
        object.insert("budgetTokens".to_owned(), json!(budget_tokens));
    }
    Value::Object(object)
}
