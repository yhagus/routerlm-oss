//! Anthropic Messages toward the client, the counterpart of
//! `src/inference/protocols/anthropic-messages/anthropic-messages-client-converter.ts`.
//! Validation follows its zod schema check for check, so a refused request
//! gets Nest's message; streamed answers are named server-sent events.

use serde_json::{Map, Value, json};

use crate::inference::models::gateway_error::{ErrorOrigin, GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::{
    AssistantContentPart, CacheMarker, CacheTtl, FunctionTool, ImageSource, InferenceMessage,
    InferenceRequest, InferenceResponse, InferenceStreamEvent, Reasoning, ReasoningEffort,
    ResponseFormat, StopReason, StreamOptions, TextPart, TokenUsage, ToolCallPart, ToolChoice,
    UserContentPart,
};
use crate::inference::protocols::client_protocol_converter::{
    ClientProtocolConverter, ClientStreamWriter, ResponseContext,
};
use crate::libs::models::js_json::{js_string, to_js_json};
use crate::libs::models::zod_issues::{
    Issues, Path, PathSegment, array, at, boolean, invalid_discriminator, invalid_union, literal,
    non_empty_string, nullish, number, object, one_of, optional, positive_int, record, string,
};

const MESSAGE_ID_PREFIX: &str = "msg_";
const RESPONSE_FORMAT_NAME: &str = "response";
const DEFAULT_ADAPTIVE_EFFORT: ReasoningEffort = ReasoningEffort::High;
const SUPPORTED_BLOCKS: [&str; 6] = [
    "text",
    "image",
    "tool_result",
    "thinking",
    "redacted_thinking",
    "tool_use",
];
const SUPPORTED_IMAGE_SOURCES: [&str; 2] = ["base64", "url"];
const MESSAGE_ROLES: [&str; 2] = ["user", "assistant"];
const TOOL_CHOICE_TYPES: [&str; 4] = ["auto", "any", "tool", "none"];
const THINKING_TYPES: [&str; 3] = ["enabled", "adaptive", "disabled"];
const CACHE_TTLS: [(&str, CacheTtl); 2] =
    [("5m", CacheTtl::FiveMinutes), ("1h", CacheTtl::OneHour)];
/// `CLIENT_EFFORT_LEVELS`: Anthropic's `max` is the gateway's `xhigh`.
const CLIENT_EFFORTS: [(&str, ReasoningEffort); 5] = [
    ("low", ReasoningEffort::Low),
    ("medium", ReasoningEffort::Medium),
    ("high", ReasoningEffort::High),
    ("xhigh", ReasoningEffort::Xhigh),
    ("max", ReasoningEffort::Xhigh),
];

pub(crate) struct AnthropicMessagesClientConverter;

pub(crate) static ANTHROPIC_MESSAGES_CLIENT_CONVERTER: AnthropicMessagesClientConverter =
    AnthropicMessagesClientConverter;

impl ClientProtocolConverter for AnthropicMessagesClientConverter {
    fn protocol(&self) -> &'static str {
        "anthropic-messages"
    }

    fn parse_request(&self, body: Option<&Value>) -> Result<InferenceRequest, GatewayError> {
        refuse_out_of_scope_features(body)?;
        let mut issues = Issues::default();
        let parsed = parse_request_schema(body, &mut issues);
        match parsed {
            Some(request) if issues.is_empty() => Ok(request),
            _ => Err(GatewayError::client(
                GatewayErrorCode::InvalidRequest,
                format!("Invalid request: {}", issues.prettify()),
            )),
        }
    }

    fn write_response(
        &self,
        response: &InferenceResponse,
        _request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Value {
        let mut written = message_header(context);
        let content: Vec<Value> = response.content.iter().map(write_content_block).collect();
        written.insert("content".to_owned(), Value::Array(content));
        written.insert(
            "stop_reason".to_owned(),
            json!(stop_reason_of(response.stop_reason)),
        );
        written.insert("stop_sequence".to_owned(), Value::Null);
        written.insert("usage".to_owned(), write_usage(&response.usage));
        Value::Object(written)
    }

    fn start_stream(
        &self,
        _request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Box<dyn ClientStreamWriter> {
        Box::new(AnthropicMessagesStreamWriter {
            header: message_header(context),
            blocks: ContentBlockWriter::default(),
            stop_reason: StopReason::End,
            usage: TokenUsage::default(),
        })
    }

    fn write_error(&self, error: &GatewayError) -> Value {
        json!({
            "type": "error",
            "error": {
                "type": error_type_of(error.code),
                "message": error.message,
                "code": error.code.as_str(),
            },
        })
    }

    fn write_stream_error(&self, error: &GatewayError) -> String {
        named_event("error", &self.write_error(error))
    }
}

/// `ERROR_TYPES`: Anthropic's error type for each gateway error code.
fn error_type_of(code: GatewayErrorCode) -> &'static str {
    match code {
        GatewayErrorCode::InvalidRequest | GatewayErrorCode::NoCapableRoute => {
            "invalid_request_error"
        }
        GatewayErrorCode::InvalidApiKey => "authentication_error",
        GatewayErrorCode::SpendLimitReached => "billing_error",
        GatewayErrorCode::ModelNotAllowed => "permission_error",
        GatewayErrorCode::ModelNotFound => "not_found_error",
        GatewayErrorCode::RequestTooLarge => "request_too_large",
        GatewayErrorCode::RequestRateExceeded
        | GatewayErrorCode::ConcurrencyWaitExceeded
        | GatewayErrorCode::UpstreamRateLimited => "rate_limit_error",
        GatewayErrorCode::UpstreamError | GatewayErrorCode::UpstreamTimeout => "api_error",
    }
}

/// `STOP_REASONS`.
fn stop_reason_of(stop_reason: StopReason) -> &'static str {
    match stop_reason {
        StopReason::End | StopReason::Other => "end_turn",
        StopReason::MaxTokens => "max_tokens",
        StopReason::ToolCalls => "tool_use",
        StopReason::StopSequence => "stop_sequence",
        StopReason::ContentFilter => "refusal",
    }
}

fn message_header(context: &ResponseContext) -> Map<String, Value> {
    let mut header = Map::new();
    header.insert(
        "id".to_owned(),
        json!(format!("{MESSAGE_ID_PREFIX}{}", context.request_id)),
    );
    header.insert("type".to_owned(), json!("message"));
    header.insert("role".to_owned(), json!("assistant"));
    header.insert("model".to_owned(), json!(context.model_name));
    header
}

fn write_content_block(part: &AssistantContentPart) -> Value {
    match part {
        AssistantContentPart::Text(part) => json!({ "type": "text", "text": part.text }),
        AssistantContentPart::Reasoning { text, signature } => json!({
            "type": "thinking",
            "thinking": text,
            "signature": signature.as_deref().unwrap_or_default(),
        }),
        AssistantContentPart::ToolCall(call) => json!({
            "type": "tool_use",
            "id": call.id,
            "name": call.name,
            "input": tool_input_of(&call.arguments),
        }),
    }
}

/// `toolInputOf`: the arguments as an object, `{}` when they are not one.
fn tool_input_of(arguments: &str) -> Value {
    match serde_json::from_str::<Value>(arguments) {
        Ok(input @ Value::Object(_)) => input,
        _ => Value::Object(Map::new()),
    }
}

fn write_usage(usage: &TokenUsage) -> Value {
    json!({
        "input_tokens": usage.input_tokens.unwrap_or(0.0),
        "cache_creation_input_tokens": usage.cache_write_tokens,
        "cache_read_input_tokens": usage.cache_read_tokens,
        "output_tokens": usage.output_tokens.unwrap_or(0.0),
    })
}

fn named_event(name: &str, data: &Value) -> String {
    format!("event: {name}\ndata: {}\n\n", to_js_json(data))
}

/// `AnthropicMessagesStreamWriter`: `message_start`, the content blocks, then
/// the stop reason and usage in `message_delta` and `message_stop`.
struct AnthropicMessagesStreamWriter {
    header: Map<String, Value>,
    blocks: ContentBlockWriter,
    stop_reason: StopReason,
    usage: TokenUsage,
}

impl ClientStreamWriter for AnthropicMessagesStreamWriter {
    fn start(&mut self) -> String {
        let mut message = self.header.clone();
        message.insert("content".to_owned(), json!([]));
        message.insert("stop_reason".to_owned(), Value::Null);
        message.insert("stop_sequence".to_owned(), Value::Null);
        message.insert("usage".to_owned(), write_usage(&TokenUsage::default()));
        named_event(
            "message_start",
            &json!({ "type": "message_start", "message": message }),
        )
    }

    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError> {
        match event {
            InferenceStreamEvent::Finish { stop_reason } => {
                self.stop_reason = *stop_reason;
                Ok(String::new())
            }
            InferenceStreamEvent::Usage(report) => {
                self.usage = report.usage;
                Ok(String::new())
            }
            content => self.blocks.write(content),
        }
    }

    fn end(&mut self) -> String {
        let message_delta = named_event(
            "message_delta",
            &json!({
                "type": "message_delta",
                "delta": { "stop_reason": stop_reason_of(self.stop_reason), "stop_sequence": null },
                "usage": write_usage(&self.usage),
            }),
        );
        let message_stop = named_event("message_stop", &json!({ "type": "message_stop" }));
        format!(
            "{}{message_delta}{message_stop}",
            self.blocks.close_open_block()
        )
    }
}

#[derive(Clone, Copy, PartialEq)]
enum OpenBlock {
    Text,
    Thinking { is_signed: bool },
    ToolUse { tool_index: f64 },
}

/// `ContentBlockWriter`: opens, fills and closes one content block at a time.
#[derive(Default)]
struct ContentBlockWriter {
    /// The index of the open or last block; `None` before the first.
    index: Option<u64>,
    open: Option<OpenBlock>,
}

impl ContentBlockWriter {
    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError> {
        Ok(match event {
            InferenceStreamEvent::TextDelta { text } => {
                let opening = if self.open == Some(OpenBlock::Text) {
                    String::new()
                } else {
                    self.start(OpenBlock::Text, json!({ "type": "text", "text": "" }))
                };
                opening + &self.delta(json!({ "type": "text_delta", "text": text }))
            }
            InferenceStreamEvent::ReasoningDelta { text } => {
                self.start_thinking_unless_open()
                    + &self.delta(json!({ "type": "thinking_delta", "thinking": text }))
            }
            InferenceStreamEvent::ReasoningSignature { signature } => {
                let written = self.start_thinking_unless_open()
                    + &self.delta(json!({ "type": "signature_delta", "signature": signature }));
                self.open = Some(OpenBlock::Thinking { is_signed: true });
                written
            }
            InferenceStreamEvent::ToolCallStart { index, id, name } => self.start(
                OpenBlock::ToolUse { tool_index: *index },
                json!({ "type": "tool_use", "id": id, "name": name, "input": {} }),
            ),
            InferenceStreamEvent::ToolCallDelta {
                index,
                arguments_delta,
            } => {
                if self.open != Some(OpenBlock::ToolUse { tool_index: *index }) {
                    return Err(GatewayError::new(
                        GatewayErrorCode::UpstreamError,
                        "The upstream interleaved tool call arguments",
                        ErrorOrigin::Upstream,
                    ));
                }
                self.delta(json!({ "type": "input_json_delta", "partial_json": arguments_delta }))
            }
            InferenceStreamEvent::Finish { .. } | InferenceStreamEvent::Usage(_) => String::new(),
        })
    }

    fn close_open_block(&mut self) -> String {
        if self.open.take().is_none() {
            return String::new();
        }
        named_event(
            "content_block_stop",
            &json!({ "type": "content_block_stop", "index": self.index }),
        )
    }

    fn start_thinking_unless_open(&mut self) -> String {
        if self.open == Some(OpenBlock::Thinking { is_signed: false }) {
            return String::new();
        }
        self.start(
            OpenBlock::Thinking { is_signed: false },
            json!({ "type": "thinking", "thinking": "", "signature": "" }),
        )
    }

    fn start(&mut self, block: OpenBlock, content_block: Value) -> String {
        let closing = self.close_open_block();
        let index = self.index.map_or(0, |index| index + 1);
        self.index = Some(index);
        self.open = Some(block);
        closing
            + &named_event(
                "content_block_start",
                &json!({
                    "type": "content_block_start",
                    "index": index,
                    "content_block": content_block,
                }),
            )
    }

    fn delta(&self, delta: Value) -> String {
        named_event(
            "content_block_delta",
            &json!({ "type": "content_block_delta", "index": self.index, "delta": delta }),
        )
    }
}

fn unsupported(feature: &str) -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::InvalidRequest,
        format!("Not supported: {feature}"),
    )
}

/// `refuseOutOfScopeFeatures`: names a feature the gateway does not serve,
/// when the body has the loose shape `featureRefusedSchema` accepts.
fn refuse_out_of_scope_features(body: Option<&Value>) -> Result<(), GatewayError> {
    let Some(Value::Object(body)) = body else {
        return Ok(());
    };
    let is_array_of_objects = |value: Option<&Value>| {
        value.is_none_or(|value| {
            value
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_object))
        })
    };
    let tools = body.get("tools");
    let messages = body.get("messages");
    if !is_array_of_objects(tools) || !is_array_of_objects(messages) {
        return Ok(());
    }
    if body.contains_key("mcp_servers") {
        return Err(unsupported("MCP servers (`mcp_servers`)"));
    }
    let server_tool = tools
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|tool| tool.get("type"))
        .find(|kind| kind.as_str() != Some("custom"));
    if let Some(kind) = server_tool {
        return Err(unsupported(&format!(
            "tools of type `{}`; only custom tools are supported",
            js_string(Some(kind))
        )));
    }
    for message in messages.and_then(Value::as_array).into_iter().flatten() {
        if message.get("role").and_then(Value::as_str) == Some("system") {
            return Err(unsupported(
                "messages with role `system`; use the top-level `system`",
            ));
        }
        refuse_unsupported_blocks(message.get("content"))?;
    }
    Ok(())
}

fn refuse_unsupported_blocks(content: Option<&Value>) -> Result<(), GatewayError> {
    let Some(blocks) = content
        .and_then(Value::as_array)
        .filter(|blocks| blocks.iter().all(Value::is_object))
    else {
        return Ok(());
    };
    for block in blocks {
        if let Some(kind) = block.get("type").and_then(Value::as_str)
            && !SUPPORTED_BLOCKS.contains(&kind)
        {
            return Err(unsupported(&format!("content blocks of type `{kind}`")));
        }
        if let Some(source) = block.get("source").and_then(Value::as_object) {
            let kind = js_string(source.get("type"));
            if !SUPPORTED_IMAGE_SOURCES.contains(&kind.as_str()) {
                return Err(unsupported(&format!("content sources of type `{kind}`")));
            }
        }
        refuse_unsupported_blocks(block.get("content"))?;
    }
    Ok(())
}

/// `requestSchema` then `toInferenceRequest`.
fn parse_request_schema(body: Option<&Value>, issues: &mut Issues) -> Option<InferenceRequest> {
    let root: Path = Vec::new();
    let body = object(body, &root, issues)?;
    let field = |name: &'static str| (body.get(name), at(&root, PathSegment::Key(name)));

    let (value, path) = field("model");
    let model = non_empty_string(value, &path, issues);
    let (value, path) = field("max_tokens");
    let max_tokens = positive_int(value, &path, issues);
    let (value, path) = field("system");
    let system = optional(value, |value| system_of(value, &path, issues));
    let (value, path) = field("messages");
    let messages = parse_messages(value, &path, issues);
    let (value, path) = field("tools");
    let tools = optional(value, |value| parse_tools(value, &path, issues));
    let (value, path) = field("tool_choice");
    let tool_choice = optional(value, |value| parse_tool_choice(value, &path, issues));
    let (value, path) = field("thinking");
    let thinking = optional(value, |value| parse_thinking(value, &path, issues));
    let (value, path) = field("output_config");
    let output_config = optional(value, |value| parse_output_config(value, &path, issues));
    let (value, path) = field("temperature");
    let temperature = optional(value, |value| {
        number(Some(value), (Some(0.0), Some(1.0)), &path, issues)
    });
    let (value, path) = field("top_p");
    let top_p = optional(value, |value| {
        number(Some(value), (Some(0.0), Some(1.0)), &path, issues)
    });
    let (value, path) = field("stop_sequences");
    let stop_sequences = optional(value, |value| parse_strings(value, &path, issues));
    let (value, path) = field("stream");
    let stream = optional(value, |value| boolean(Some(value), &path, issues));
    let (value, path) = field("cache_control");
    let cache_control = nullish(value, |value| cache_marker_of(Some(value), &path, issues));

    if !issues.is_empty() {
        return None;
    }
    let mut messages = messages?;
    if let Some(marker) = cache_control.flatten() {
        mark_last_block(&mut messages, marker);
    }
    let (tool_choice, parallel_tool_calls) = tool_choice.flatten().unzip();
    let output_config = output_config.flatten().unwrap_or_default();
    Some(InferenceRequest {
        model: model?.to_owned(),
        system: system.flatten().unwrap_or_default(),
        messages,
        tools: tools.flatten().unwrap_or_default(),
        tool_choice,
        parallel_tool_calls: parallel_tool_calls.flatten(),
        response_format: output_config.format,
        reasoning: reasoning_of(thinking.flatten(), output_config.effort),
        max_output_tokens: max_tokens,
        temperature: temperature.flatten(),
        top_p: top_p.flatten(),
        stop_sequences: stop_sequences.flatten(),
        service_tier: None,
        prompt_cache_key: None,
        stream: (stream.flatten() == Some(true)).then_some(StreamOptions {
            includes_usage: true,
        }),
    })
}

/// `cacheControlSchema`: `{ type: 'ephemeral', ttl?: '5m' | '1h' }`.
fn cache_marker_of(value: Option<&Value>, path: &Path, issues: &mut Issues) -> Option<CacheMarker> {
    let cache_control = object(value, path, issues)?;
    let is_ephemeral = literal(
        cache_control.get("type"),
        "ephemeral",
        &at(path, PathSegment::Key("type")),
        issues,
    );
    let ttl_path = at(path, PathSegment::Key("ttl"));
    let ttl = optional(cache_control.get("ttl"), |value| {
        one_of(Some(value), &CACHE_TTLS, &ttl_path, issues)
    });
    let ttl = ttl?;
    is_ephemeral.then_some(CacheMarker { ttl })
}

/// A block's `cache_control` (nullish), checked without recording issues:
/// blocks sit inside unions whose failure zod reports as one issue.
fn block_cache_marker(block: &Map<String, Value>) -> Result<Option<CacheMarker>, ()> {
    match block.get("cache_control") {
        None | Some(Value::Null) => Ok(None),
        Some(value) => {
            let mut ignored = Issues::default();
            cache_marker_of(Some(value), &Vec::new(), &mut ignored)
                .filter(|_| ignored.is_empty())
                .map(Some)
                .ok_or(())
        }
    }
}

/// `z.union([z.string(), z.array(textBlockSchema)])`.
fn system_of(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<TextPart>> {
    let parts = match value {
        Value::String(text) => Some(vec![TextPart::new(text.clone())]),
        Value::Array(blocks) => blocks.iter().map(text_block_of).collect(),
        _ => None,
    };
    if parts.is_none() {
        invalid_union(path, issues);
    }
    parts
}

/// `textBlockSchema` as a part.
fn text_block_of(block: &Value) -> Option<TextPart> {
    let block = block.as_object()?;
    if block.get("type").and_then(Value::as_str) != Some("text") {
        return None;
    }
    let text = block.get("text").and_then(Value::as_str)?;
    Some(TextPart {
        text: text.to_owned(),
        cache_marker: block_cache_marker(block).ok()?,
    })
}

/// `imageBlockSchema` as a part.
fn image_block_of(block: &Value) -> Option<UserContentPart> {
    let block = block.as_object()?;
    if block.get("type").and_then(Value::as_str) != Some("image") {
        return None;
    }
    let source = block.get("source").and_then(Value::as_object)?;
    let non_empty = |name: &str| {
        source
            .get(name)
            .and_then(Value::as_str)
            .filter(|text| !text.is_empty())
    };
    let source = match source.get("type").and_then(Value::as_str)? {
        "base64" => ImageSource::Base64 {
            media_type: non_empty("media_type")?.to_owned(),
            data: source.get("data").and_then(Value::as_str)?.to_owned(),
        },
        "url" => ImageSource::Url {
            url: non_empty("url")?.to_owned(),
        },
        _ => return None,
    };
    Some(UserContentPart::Image {
        source,
        cache_marker: block_cache_marker(block).ok()?,
    })
}

fn user_part_of(block: &Value) -> Option<UserContentPart> {
    text_block_of(block)
        .map(UserContentPart::Text)
        .or_else(|| image_block_of(block))
}

fn parse_messages(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<Vec<InferenceMessage>> {
    let items = array(value, path, issues)?;
    let mut messages = Vec::new();
    let mut is_valid = true;
    for (index, item) in items.iter().enumerate() {
        let item_path = at(path, PathSegment::Index(index));
        match parse_message(item, &item_path, issues) {
            Some(parsed) => messages.extend(parsed),
            None => is_valid = false,
        }
    }
    if items.is_empty() {
        issues.add(path, "Too small: expected array to have >=1 items");
        return None;
    }
    is_valid.then_some(messages)
}

/// `messageSchema` then `toInferenceMessages`: a user message's tool results
/// become tool messages, in order among its other blocks.
fn parse_message(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<InferenceMessage>> {
    let message = object(Some(value), path, issues)?;
    let role = message.get("role").and_then(Value::as_str);
    let Some(role) = role.filter(|role| MESSAGE_ROLES.contains(role)) else {
        invalid_discriminator(path, "role", &MESSAGE_ROLES, issues);
        return None;
    };
    let content_path = at(path, PathSegment::Key("content"));
    let content = message.get("content");
    let parsed = match (role, content) {
        ("user", Some(Value::String(text))) => Some(vec![InferenceMessage::User {
            content: vec![UserContentPart::Text(TextPart::new(text.clone()))],
        }]),
        ("assistant", Some(Value::String(text))) => Some(vec![InferenceMessage::Assistant {
            content: vec![AssistantContentPart::Text(TextPart::new(text.clone()))],
        }]),
        ("user", Some(Value::Array(blocks))) => user_messages_of(blocks),
        ("assistant", Some(Value::Array(blocks))) => blocks
            .iter()
            .map(assistant_parts_of)
            .collect::<Option<Vec<_>>>()
            .map(|parts| {
                vec![InferenceMessage::Assistant {
                    content: parts.into_iter().flatten().collect(),
                }]
            }),
        _ => None,
    };
    if parsed.is_none() {
        invalid_union(&content_path, issues);
    }
    parsed
}

fn user_messages_of(blocks: &[Value]) -> Option<Vec<InferenceMessage>> {
    let mut messages = Vec::new();
    let mut user_content = Vec::new();
    for block in blocks {
        let is_tool_result = block.get("type").and_then(Value::as_str) == Some("tool_result");
        if !is_tool_result {
            user_content.push(user_part_of(block)?);
            continue;
        }
        if !user_content.is_empty() {
            messages.push(InferenceMessage::User {
                content: std::mem::take(&mut user_content),
            });
        }
        messages.push(tool_result_of(block.as_object()?)?);
    }
    if !user_content.is_empty() {
        messages.push(InferenceMessage::User {
            content: user_content,
        });
    }
    Some(messages)
}

/// `toolResultBlockSchema` then `toolResultContent`: the block's cache marker
/// goes on its last part.
fn tool_result_of(block: &Map<String, Value>) -> Option<InferenceMessage> {
    let tool_call_id = block
        .get("tool_use_id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())?;
    let mut content = match block.get("content") {
        None => Vec::new(),
        Some(Value::String(text)) => vec![UserContentPart::Text(TextPart::new(text.clone()))],
        Some(Value::Array(parts)) => parts.iter().map(user_part_of).collect::<Option<_>>()?,
        Some(_) => return None,
    };
    let marker = block_cache_marker(block).ok()?;
    if let Some(marker) = marker
        && let Some(last) = content.last_mut()
    {
        set_cache_marker(last, marker);
    }
    Some(InferenceMessage::Tool {
        tool_call_id: tool_call_id.to_owned(),
        content,
    })
}

fn set_cache_marker(part: &mut UserContentPart, marker: CacheMarker) {
    match part {
        UserContentPart::Text(part) => part.cache_marker = Some(marker),
        UserContentPart::Image { cache_marker, .. } => *cache_marker = Some(marker),
    }
}

/// `assistantBlockSchema` then `toAssistantContentPart`.
fn assistant_parts_of(block: &Value) -> Option<Vec<AssistantContentPart>> {
    let object = block.as_object()?;
    let text_of = |name: &str| object.get(name).and_then(Value::as_str);
    let non_empty = |name: &str| text_of(name).filter(|text| !text.is_empty());
    match text_of("type")? {
        "text" => text_block_of(block).map(|part| vec![AssistantContentPart::Text(part)]),
        "thinking" => {
            let thinking = text_of("thinking")?;
            let signature = text_of("signature")?;
            Some(vec![AssistantContentPart::Reasoning {
                text: thinking.to_owned(),
                signature: (!signature.is_empty()).then(|| signature.to_owned()),
            }])
        }
        "redacted_thinking" => Some(Vec::new()),
        "tool_use" => {
            let id = non_empty("id")?;
            let name = non_empty("name")?;
            let input = object.get("input").filter(|input| input.is_object())?;
            Some(vec![AssistantContentPart::ToolCall(ToolCallPart {
                id: id.to_owned(),
                name: name.to_owned(),
                arguments: to_js_json(input),
            })])
        }
        _ => None,
    }
}

/// `markLastBlock`: the request's `cache_control` marks the conversation's
/// last block, unless the last turn is the assistant's or it is marked.
fn mark_last_block(messages: &mut [InferenceMessage], marker: CacheMarker) {
    let last_part = match messages.last_mut() {
        Some(InferenceMessage::User { content } | InferenceMessage::Tool { content, .. }) => {
            content.last_mut()
        }
        Some(InferenceMessage::Assistant { .. }) | None => None,
    };
    if let Some(part) = last_part
        && part.cache_marker().is_none()
    {
        set_cache_marker(part, marker);
    }
}

fn parse_tools(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<FunctionTool>> {
    let items = array(Some(value), path, issues)?;
    let mut tools = Vec::with_capacity(items.len());
    let mut is_valid = true;
    for (index, item) in items.iter().enumerate() {
        let item_path = at(path, PathSegment::Index(index));
        match parse_tool(item, &item_path, issues) {
            Some(tool) => tools.push(tool),
            None => is_valid = false,
        }
    }
    is_valid.then_some(tools)
}

fn parse_tool(value: &Value, path: &Path, issues: &mut Issues) -> Option<FunctionTool> {
    let tool = object(Some(value), path, issues)?;
    let field = |name: &'static str| (tool.get(name), at(path, PathSegment::Key(name)));
    let (value, type_path) = field("type");
    let has_type = value.is_none() || literal(value, "custom", &type_path, issues);
    let (value, name_path) = field("name");
    let name = non_empty_string(value, &name_path, issues);
    let (value, description_path) = field("description");
    let description = optional(value, |value| {
        string(Some(value), &description_path, issues)
    });
    let (value, schema_path) = field("input_schema");
    let parameters = record(value, &schema_path, issues);
    let (value, strict_path) = field("strict");
    let strict = nullish(value, |value| boolean(Some(value), &strict_path, issues));
    let (value, cache_path) = field("cache_control");
    let cache_marker = nullish(value, |value| {
        cache_marker_of(Some(value), &cache_path, issues)
    });
    if !has_type {
        return None;
    }
    Some(FunctionTool {
        name: name?.to_owned(),
        description: description?.map(str::to_owned),
        parameters: parameters?.clone(),
        strict: strict?,
        cache_marker: cache_marker?,
    })
}

/// The tool choice, and `parallelToolCalls: false` when the client disables
/// parallel tool use.
fn parse_tool_choice(
    value: &Value,
    path: &Path,
    issues: &mut Issues,
) -> Option<(ToolChoice, Option<bool>)> {
    let choice = object(Some(value), path, issues)?;
    let kind = choice.get("type").and_then(Value::as_str);
    let Some(kind) = kind.filter(|kind| TOOL_CHOICE_TYPES.contains(kind)) else {
        invalid_discriminator(path, "type", &TOOL_CHOICE_TYPES, issues);
        return None;
    };
    let field = |name: &'static str| (choice.get(name), at(path, PathSegment::Key(name)));
    let tool_name = if kind == "tool" {
        let (value, name_path) = field("name");
        Some(non_empty_string(value, &name_path, issues)?)
    } else {
        None
    };
    let disables_parallel = if kind == "none" {
        None
    } else {
        let (value, parallel_path) = field("disable_parallel_tool_use");
        optional(value, |value| boolean(Some(value), &parallel_path, issues))?
    };
    let tool_choice = match (kind, tool_name) {
        ("auto", _) => ToolChoice::Auto,
        ("any", _) => ToolChoice::Required,
        ("none", _) => ToolChoice::None,
        (_, name) => ToolChoice::Tool {
            name: name.unwrap_or_default().to_owned(),
        },
    };
    let parallel_tool_calls = (disables_parallel == Some(true)).then_some(false);
    Some((tool_choice, parallel_tool_calls))
}

#[derive(Clone, Copy)]
enum Thinking {
    Enabled { budget_tokens: f64 },
    Adaptive,
    Disabled,
}

fn parse_thinking(value: &Value, path: &Path, issues: &mut Issues) -> Option<Thinking> {
    let thinking = object(Some(value), path, issues)?;
    match thinking.get("type").and_then(Value::as_str) {
        Some("enabled") => {
            let budget_path = at(path, PathSegment::Key("budget_tokens"));
            let budget_tokens = positive_int(thinking.get("budget_tokens"), &budget_path, issues)?;
            Some(Thinking::Enabled { budget_tokens })
        }
        Some("adaptive") => Some(Thinking::Adaptive),
        Some("disabled") => Some(Thinking::Disabled),
        _ => {
            invalid_discriminator(path, "type", &THINKING_TYPES, issues);
            None
        }
    }
}

#[derive(Default)]
struct OutputConfig {
    effort: Option<ReasoningEffort>,
    format: Option<ResponseFormat>,
}

fn parse_output_config(value: &Value, path: &Path, issues: &mut Issues) -> Option<OutputConfig> {
    let config = object(Some(value), path, issues)?;
    let effort_path = at(path, PathSegment::Key("effort"));
    let effort = optional(config.get("effort"), |value| {
        one_of(Some(value), &CLIENT_EFFORTS, &effort_path, issues)
    });
    let format_path = at(path, PathSegment::Key("format"));
    let format = nullish(config.get("format"), |value| {
        let format = object(Some(value), &format_path, issues)?;
        let is_json_schema = literal(
            format.get("type"),
            "json_schema",
            &at(&format_path, PathSegment::Key("type")),
            issues,
        );
        let schema = record(
            format.get("schema"),
            &at(&format_path, PathSegment::Key("schema")),
            issues,
        )?;
        is_json_schema.then(|| ResponseFormat::JsonSchema {
            name: RESPONSE_FORMAT_NAME.to_owned(),
            schema: schema.clone(),
            strict: None,
        })
    });
    Some(OutputConfig {
        effort: effort?,
        format: format?,
    })
}

/// `toReasoning`.
fn reasoning_of(thinking: Option<Thinking>, effort: Option<ReasoningEffort>) -> Option<Reasoning> {
    let with_effort = |effort| Reasoning {
        effort: Some(effort),
        budget_tokens: None,
    };
    match thinking {
        Some(Thinking::Enabled { budget_tokens }) => Some(Reasoning {
            effort: None,
            budget_tokens: Some(budget_tokens),
        }),
        Some(Thinking::Disabled) => Some(with_effort(ReasoningEffort::None)),
        Some(Thinking::Adaptive) => Some(with_effort(effort.unwrap_or(DEFAULT_ADAPTIVE_EFFORT))),
        None => effort.map(with_effort),
    }
}

/// `z.array(z.string())`.
fn parse_strings(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<String>> {
    let items = array(Some(value), path, issues)?;
    let mut strings = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let item_path = at(path, PathSegment::Index(index));
        if let Some(text) = string(Some(item), &item_path, issues) {
            strings.push(text.to_owned());
        }
    }
    (strings.len() == items.len()).then_some(strings)
}
