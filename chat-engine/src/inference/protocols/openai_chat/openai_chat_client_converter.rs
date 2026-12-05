//! OpenAI Chat Completions toward the client, the counterpart of
//! `src/inference/protocols/openai-chat/openai-chat-client-converter.ts`.
//! Validation follows its zod schema check for check, so a refused request
//! gets Nest's message word for word.

use serde_json::{Map, Value, json};

use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::{
    AssistantContentPart, FunctionTool, ImageSource, InferenceMessage, InferenceRequest,
    InferenceResponse, InferenceStreamEvent, Reasoning, ReasoningEffort, ResponseFormat,
    StreamOptions, TextPart, TokenUsage, ToolCallPart, ToolChoice, UserContentPart,
};
use crate::inference::models::service_tier::service_tier_of_openai_client;
use crate::inference::protocols::client_protocol_converter::{
    ClientProtocolConverter, ClientStreamWriter, ResponseContext,
};
use crate::inference::protocols::openai_chat::openai_chat_usage::{finish_reason_of, write_usage};
use crate::libs::models::js_json::to_js_json;
use crate::libs::models::zod_issues::{
    Issues, Path, PathSegment, array, at, boolean, invalid_discriminator, invalid_union, literal,
    non_empty_string, number, object, one_of, positive_int, record, string,
};

const COMPLETION_ID_PREFIX: &str = "chatcmpl-";
const STREAM_END_EVENT: &str = "data: [DONE]\n\n";
const DATA_URL_PREFIX: &str = "data:";
const BASE64_MARKER: &str = ";base64,";
const SUPPORTED_CONTENT_PARTS: [&str; 2] = ["text", "image_url"];
const MESSAGE_ROLES: [&str; 5] = ["system", "developer", "user", "assistant", "tool"];
const RESPONSE_FORMAT_TYPES: [&str; 3] = ["text", "json_object", "json_schema"];

pub(crate) struct OpenAiChatClientConverter;

pub(crate) static OPENAI_CHAT_CLIENT_CONVERTER: OpenAiChatClientConverter =
    OpenAiChatClientConverter;

impl ClientProtocolConverter for OpenAiChatClientConverter {
    fn protocol(&self) -> &'static str {
        "openai-chat"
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
        let mut text = String::new();
        let mut reasoning = String::new();
        let mut tool_calls = Vec::new();
        for part in &response.content {
            match part {
                AssistantContentPart::Text(part) => text.push_str(&part.text),
                AssistantContentPart::Reasoning { text: reasoned, .. } => {
                    reasoning.push_str(reasoned);
                }
                AssistantContentPart::ToolCall(call) => tool_calls.push(call),
            }
        }
        let mut message = Map::new();
        message.insert("role".to_owned(), json!("assistant"));
        message.insert(
            "content".to_owned(),
            if text.is_empty() {
                Value::Null
            } else {
                json!(text)
            },
        );
        if !reasoning.is_empty() {
            message.insert("reasoning_content".to_owned(), json!(reasoning));
        }
        if !tool_calls.is_empty() {
            let written: Vec<Value> = tool_calls
                .into_iter()
                .map(|call| {
                    json!({
                        "id": call.id,
                        "type": "function",
                        "function": { "name": call.name, "arguments": call.arguments },
                    })
                })
                .collect();
            message.insert("tool_calls".to_owned(), Value::Array(written));
        }
        let mut written = response_header(context, "chat.completion");
        written.extend(json_object(json!({
            "choices": [{
                "index": 0,
                "message": message,
                "logprobs": null,
                "finish_reason": finish_reason_of(response.stop_reason),
            }],
            "usage": write_usage(&response.usage),
        })));
        Value::Object(written)
    }

    fn start_stream(
        &self,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Box<dyn ClientStreamWriter> {
        Box::new(OpenAiChatStreamWriter {
            header: response_header(context, "chat.completion.chunk"),
            is_usage_requested: request.stream.is_some_and(|stream| stream.includes_usage),
            usage: None,
        })
    }

    fn write_stream_error(&self, error: &GatewayError) -> String {
        server_sent_event(&self.write_error(error))
    }

    fn write_error(&self, error: &GatewayError) -> Value {
        json!({
            "error": {
                "message": error.message,
                "type": error_type_of(error.status()),
                "param": null,
                "code": error.code.as_str(),
            }
        })
    }
}

/// `responseHeader`: the fields every answer and chunk of one request share.
fn response_header(context: &ResponseContext, object: &str) -> Map<String, Value> {
    json_object(json!({
        "id": format!("{COMPLETION_ID_PREFIX}{}", context.request_id),
        "object": object,
        "created": context.created_at.unix_timestamp(),
        "model": context.model_name,
    }))
}

fn json_object(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(object) => object,
        _ => Map::new(),
    }
}

fn server_sent_event(data: &Value) -> String {
    format!("data: {}\n\n", to_js_json(data))
}

/// `OpenAiChatStreamWriter`: one chunk per event, then the usage chunk the
/// client asked for and `[DONE]`.
struct OpenAiChatStreamWriter {
    header: Map<String, Value>,
    is_usage_requested: bool,
    usage: Option<TokenUsage>,
}

impl ClientStreamWriter for OpenAiChatStreamWriter {
    fn start(&mut self) -> String {
        self.chunk(json!({ "role": "assistant", "content": "" }), None)
    }

    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError> {
        Ok(match event {
            InferenceStreamEvent::TextDelta { text } => self.chunk(json!({ "content": text }), None),
            InferenceStreamEvent::ReasoningDelta { text } => {
                self.chunk(json!({ "reasoning_content": text }), None)
            }
            InferenceStreamEvent::ToolCallStart { index, id, name } => self.chunk(
                json!({
                    "tool_calls": [{
                        "index": index,
                        "id": id,
                        "type": "function",
                        "function": { "name": name, "arguments": "" },
                    }],
                }),
                None,
            ),
            InferenceStreamEvent::ToolCallDelta {
                index,
                arguments_delta,
            } => self.chunk(
                json!({
                    "tool_calls": [{ "index": index, "function": { "arguments": arguments_delta } }],
                }),
                None,
            ),
            InferenceStreamEvent::Finish { stop_reason } => {
                self.chunk(json!({}), Some(finish_reason_of(*stop_reason)))
            }
            InferenceStreamEvent::Usage(report) => {
                self.usage = Some(report.usage);
                String::new()
            }
            InferenceStreamEvent::ReasoningSignature { .. } => String::new(),
        })
    }

    fn end(&mut self) -> String {
        let usage_chunk = match self.usage.filter(|_| self.is_usage_requested) {
            Some(usage) => {
                let mut chunk = self.header.clone();
                chunk.insert("choices".to_owned(), json!([]));
                chunk.insert("usage".to_owned(), write_usage(&usage));
                server_sent_event(&Value::Object(chunk))
            }
            None => String::new(),
        };
        format!("{usage_chunk}{STREAM_END_EVENT}")
    }
}

impl OpenAiChatStreamWriter {
    fn chunk(&self, delta: Value, finish_reason: Option<&str>) -> String {
        let mut chunk = self.header.clone();
        chunk.insert(
            "choices".to_owned(),
            json!([{
                "index": 0,
                "delta": delta,
                "logprobs": null,
                "finish_reason": finish_reason,
            }]),
        );
        server_sent_event(&Value::Object(chunk))
    }
}

fn error_type_of(status: u16) -> &'static str {
    match status {
        500.. => "server_error",
        429 => "rate_limit_error",
        _ => "invalid_request_error",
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
    let n = body.get("n");
    let modalities = body.get("modalities");
    let tools = body.get("tools");
    let messages = body.get("messages");
    let is_loosely_shaped = n.is_none_or(Value::is_number)
        && modalities.is_none_or(|value| {
            value
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_string))
        })
        && tools.is_none_or(|value| {
            value.as_array().is_some_and(|items| {
                items.iter().all(|tool| {
                    tool.as_object()
                        .is_some_and(|tool| tool.get("type").is_none_or(Value::is_string))
                })
            })
        })
        && messages.is_none_or(|value| {
            value
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_object))
        });
    if !is_loosely_shaped {
        return Ok(());
    }
    if n.and_then(Value::as_f64).is_some_and(|n| n != 1.0) {
        return Err(unsupported("`n` other than 1 (several choices)"));
    }
    let asks_for_audio = modalities.and_then(Value::as_array).is_some_and(|items| {
        items
            .iter()
            .any(|modality| modality.as_str() != Some("text"))
    });
    if body.contains_key("audio") || asks_for_audio {
        return Err(unsupported("audio output (`audio`, `modalities`)"));
    }
    if body.contains_key("web_search_options") {
        return Err(unsupported("web search (`web_search_options`)"));
    }
    if body.contains_key("functions") {
        return Err(unsupported("legacy `functions`; use `tools`"));
    }
    let other_tool = tools
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|tool| tool.get("type"))
        .find(|kind| kind.and_then(Value::as_str) != Some("function"));
    if let Some(kind) = other_tool {
        let kind = kind.and_then(Value::as_str).unwrap_or("undefined");
        return Err(unsupported(&format!(
            "tools of type `{kind}`; only function tools are supported"
        )));
    }
    for message in messages.and_then(Value::as_array).into_iter().flatten() {
        if message.get("role").and_then(Value::as_str) == Some("function") {
            return Err(unsupported("messages with role `function`; use `tool`"));
        }
        let parts = message
            .get("content")
            .and_then(Value::as_array)
            .into_iter()
            .flatten();
        for part in parts {
            if let Some(kind) = part.get("type").and_then(Value::as_str)
                && !SUPPORTED_CONTENT_PARTS.contains(&kind)
            {
                return Err(unsupported(&format!("content parts of type `{kind}`")));
            }
        }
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
    let (value, path) = field("messages");
    let messages = parse_messages(value, &path, issues);
    let (value, path) = field("tools");
    let tools = optional(value, |value| parse_tools(value, &path, issues));
    let (value, path) = field("tool_choice");
    let tool_choice = optional(value, |value| parse_tool_choice(value, &path, issues));
    let (value, path) = field("parallel_tool_calls");
    let parallel_tool_calls = optional(value, |value| boolean(Some(value), &path, issues));
    let (value, path) = field("response_format");
    let response_format = optional(value, |value| parse_response_format(value, &path, issues));
    let (value, path) = field("reasoning_effort");
    let reasoning_effort = optional(value, |value| {
        one_of(Some(value), &ReasoningEffort::ALL, &path, issues)
    });
    let (value, path) = field("max_completion_tokens");
    let max_completion_tokens = nullish(value, |value| positive_int(Some(value), &path, issues));
    let (value, path) = field("max_tokens");
    let max_tokens = nullish(value, |value| positive_int(Some(value), &path, issues));
    let (value, path) = field("temperature");
    let temperature = nullish(value, |value| {
        number(Some(value), (Some(0.0), Some(2.0)), &path, issues)
    });
    let (value, path) = field("top_p");
    let top_p = nullish(value, |value| {
        number(Some(value), (Some(0.0), Some(1.0)), &path, issues)
    });
    let (value, path) = field("stop");
    let stop = nullish(value, |value| parse_stop(value, &path, issues));
    let (value, path) = field("prompt_cache_key");
    let prompt_cache_key = nullish(value, |value| non_empty_string(Some(value), &path, issues));
    let (value, path) = field("service_tier");
    let service_tier = nullish(value, |value| string(Some(value), &path, issues));
    let (value, path) = field("stream");
    let stream = nullish(value, |value| boolean(Some(value), &path, issues));
    let (value, path) = field("stream_options");
    let includes_usage = nullish(value, |value| parse_stream_options(value, &path, issues));

    if !issues.is_empty() {
        return None;
    }
    let (system, messages) = messages?;
    let reasoning = reasoning_effort.flatten().map(|effort| Reasoning {
        effort: Some(effort),
        budget_tokens: None,
    });
    Some(InferenceRequest {
        model: model?.to_owned(),
        system,
        messages,
        tools: tools.flatten().unwrap_or_default(),
        tool_choice: tool_choice.flatten(),
        parallel_tool_calls: parallel_tool_calls.flatten(),
        response_format: response_format.flatten(),
        reasoning,
        max_output_tokens: max_completion_tokens.flatten().or(max_tokens.flatten()),
        temperature: temperature.flatten(),
        top_p: top_p.flatten(),
        stop_sequences: stop.flatten(),
        service_tier: service_tier_of_openai_client(service_tier.flatten()),
        prompt_cache_key: prompt_cache_key.flatten().map(str::to_owned),
        stream: stream
            .flatten()
            .filter(|is_streamed| *is_streamed)
            .map(|_| StreamOptions {
                includes_usage: includes_usage.flatten() == Some(true),
            }),
    })
}

/// `.optional()`: absent is fine; anything else, `null` included, is checked.
fn optional<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None => Some(None),
        Some(value) => check(value).map(Some),
    }
}

/// `.nullish()`: absent and `null` are fine.
fn nullish<'v, T>(
    value: Option<&'v Value>,
    check: impl FnOnce(&'v Value) -> Option<T>,
) -> Option<Option<T>> {
    match value {
        None | Some(Value::Null) => Some(None),
        Some(value) => check(value).map(Some),
    }
}

type ParsedMessages = (Vec<TextPart>, Vec<InferenceMessage>);

fn parse_messages(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<ParsedMessages> {
    let items = array(value, path, issues)?;
    let mut system = Vec::new();
    let mut messages = Vec::new();
    let mut is_valid = true;
    for (index, item) in items.iter().enumerate() {
        let item_path = at(path, PathSegment::Index(index));
        match parse_message(item, &item_path, issues) {
            Some(ParsedMessage::System(parts)) => system.extend(parts),
            Some(ParsedMessage::Conversation(message)) => messages.push(message),
            None => is_valid = false,
        }
    }
    if items.is_empty() {
        issues.add(path, "Too small: expected array to have >=1 items");
        return None;
    }
    is_valid.then_some((system, messages))
}

enum ParsedMessage {
    System(Vec<TextPart>),
    Conversation(InferenceMessage),
}

fn parse_message(value: &Value, path: &Path, issues: &mut Issues) -> Option<ParsedMessage> {
    let message = object(Some(value), path, issues)?;
    let role = message.get("role").and_then(Value::as_str);
    let Some(role) = role.filter(|role| MESSAGE_ROLES.contains(role)) else {
        invalid_discriminator(path, "role", &MESSAGE_ROLES, issues);
        return None;
    };
    let field = |name: &'static str| (message.get(name), at(path, PathSegment::Key(name)));
    match role {
        "system" | "developer" => {
            let (content, content_path) = field("content");
            text_content(content, &content_path, issues).map(ParsedMessage::System)
        }
        "user" => {
            let (content, content_path) = field("content");
            user_content(content, &content_path, issues)
                .map(|content| ParsedMessage::Conversation(InferenceMessage::User { content }))
        }
        "tool" => {
            let (tool_call_id, id_path) = field("tool_call_id");
            let tool_call_id = non_empty_string(tool_call_id, &id_path, issues);
            let (content, content_path) = field("content");
            let content = text_content(content, &content_path, issues);
            Some(ParsedMessage::Conversation(InferenceMessage::Tool {
                tool_call_id: tool_call_id?.to_owned(),
                content: content?.into_iter().map(UserContentPart::Text).collect(),
            }))
        }
        _ => parse_assistant_message(message, path, issues).map(ParsedMessage::Conversation),
    }
}

fn parse_assistant_message(
    message: &Map<String, Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<InferenceMessage> {
    let field = |name: &'static str| (message.get(name), at(path, PathSegment::Key(name)));
    let (value, content_path) = field("content");
    let text = nullish(value, |value| {
        text_content(Some(value), &content_path, issues)
    });
    let (value, reasoning_path) = field("reasoning_content");
    let reasoning = nullish(value, |value| string(Some(value), &reasoning_path, issues));
    let (value, calls_path) = field("tool_calls");
    let tool_calls = nullish(value, |value| parse_tool_calls(value, &calls_path, issues));
    let (text, reasoning, tool_calls) = (text?, reasoning?, tool_calls?);

    let mut content = Vec::new();
    if let Some(reasoning) = reasoning.filter(|reasoning| !reasoning.is_empty()) {
        content.push(AssistantContentPart::Reasoning {
            text: reasoning.to_owned(),
            signature: None,
        });
    }
    // `if (message.content)`: an empty string adds nothing, an empty array does.
    let has_content =
        !matches!(message.get("content"), Some(Value::String(text)) if text.is_empty());
    if has_content && let Some(parts) = text {
        content.extend(parts.into_iter().map(AssistantContentPart::Text));
    }
    content.extend(
        tool_calls
            .unwrap_or_default()
            .into_iter()
            .map(AssistantContentPart::ToolCall),
    );
    Some(InferenceMessage::Assistant { content })
}

fn parse_tool_calls(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<ToolCallPart>> {
    let items = array(Some(value), path, issues)?;
    let mut calls = Vec::with_capacity(items.len());
    let mut is_valid = true;
    for (index, item) in items.iter().enumerate() {
        let item_path = at(path, PathSegment::Index(index));
        let Some(call) = object(Some(item), &item_path, issues) else {
            is_valid = false;
            continue;
        };
        let field = |name: &'static str| (call.get(name), at(&item_path, PathSegment::Key(name)));
        let (value, id_path) = field("id");
        let id = non_empty_string(value, &id_path, issues);
        let (value, type_path) = field("type");
        let has_type = value.is_none() || literal(value, "function", &type_path, issues);
        let (value, function_path) = field("function");
        let function = object(value, &function_path, issues).and_then(|function| {
            let name_path = at(&function_path, PathSegment::Key("name"));
            let arguments_path = at(&function_path, PathSegment::Key("arguments"));
            let name = non_empty_string(function.get("name"), &name_path, issues);
            let arguments = string(function.get("arguments"), &arguments_path, issues);
            Some((name?, arguments?))
        });
        match (id, has_type, function) {
            (Some(id), true, Some((name, arguments))) => calls.push(ToolCallPart {
                id: id.to_owned(),
                name: name.to_owned(),
                arguments: arguments.to_owned(),
            }),
            _ => is_valid = false,
        }
    }
    is_valid.then_some(calls)
}

/// `textContentSchema`: a string, or text parts.
fn text_content(value: Option<&Value>, path: &Path, issues: &mut Issues) -> Option<Vec<TextPart>> {
    match value {
        Some(Value::String(text)) => Some(vec![TextPart::new(text.clone())]),
        Some(Value::Array(parts)) => {
            let texts: Option<Vec<TextPart>> = parts.iter().map(text_part_of).collect();
            if texts.is_none() {
                invalid_union(path, issues);
            }
            texts
        }
        _ => {
            invalid_union(path, issues);
            None
        }
    }
}

fn text_part_of(part: &Value) -> Option<TextPart> {
    let part = part.as_object()?;
    if part.get("type").and_then(Value::as_str) != Some("text") {
        return None;
    }
    let text = part.get("text").and_then(Value::as_str)?;
    Some(TextPart::new(text))
}

/// The user message content: a string, or text and image parts.
fn user_content(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<Vec<UserContentPart>> {
    let parts = match value {
        Some(Value::String(text)) => {
            return Some(vec![UserContentPart::Text(TextPart::new(text.clone()))]);
        }
        Some(Value::Array(parts)) => parts,
        _ => {
            invalid_union(path, issues);
            return None;
        }
    };
    let content: Option<Vec<UserContentPart>> = parts
        .iter()
        .map(|part| {
            text_part_of(part)
                .map(UserContentPart::Text)
                .or_else(|| image_part_of(part))
        })
        .collect();
    if content.is_none() {
        invalid_union(path, issues);
    }
    content
}

fn image_part_of(part: &Value) -> Option<UserContentPart> {
    let part = part.as_object()?;
    if part.get("type").and_then(Value::as_str) != Some("image_url") {
        return None;
    }
    let url = part
        .get("image_url")
        .and_then(Value::as_object)
        .and_then(|image| image.get("url"))
        .and_then(Value::as_str)
        .filter(|url| !url.is_empty())?;
    Some(UserContentPart::Image {
        source: image_source_of(url),
        cache_marker: None,
    })
}

/// `DATA_URL` (`^data:([^;,]+);base64,(.*)$`): inline base64 images.
fn image_source_of(url: &str) -> ImageSource {
    let inline = url.strip_prefix(DATA_URL_PREFIX).and_then(|rest| {
        let media_type_end = rest.find([';', ','])?;
        let (media_type, data) = rest.split_at(media_type_end);
        let data = data.strip_prefix(BASE64_MARKER)?;
        (!media_type.is_empty()).then(|| ImageSource::Base64 {
            media_type: media_type.to_owned(),
            data: data.to_owned(),
        })
    });
    inline.unwrap_or_else(|| ImageSource::Url {
        url: url.to_owned(),
    })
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
    let has_type = literal(
        tool.get("type"),
        "function",
        &at(path, PathSegment::Key("type")),
        issues,
    );
    let function_path = at(path, PathSegment::Key("function"));
    let function = object(tool.get("function"), &function_path, issues)?;
    let field = |name: &'static str| {
        (
            function.get(name),
            at(&function_path, PathSegment::Key(name)),
        )
    };
    let (value, name_path) = field("name");
    let name = non_empty_string(value, &name_path, issues);
    let (value, description_path) = field("description");
    let description = optional(value, |value| {
        string(Some(value), &description_path, issues)
    });
    let (value, parameters_path) = field("parameters");
    let parameters = optional(value, |value| record(Some(value), &parameters_path, issues));
    let (value, strict_path) = field("strict");
    let strict = nullish(value, |value| boolean(Some(value), &strict_path, issues));
    if !has_type {
        return None;
    }
    Some(FunctionTool {
        name: name?.to_owned(),
        description: description?.map(str::to_owned),
        parameters: parameters?.cloned().unwrap_or_else(empty_parameters_schema),
        strict: strict?,
        cache_marker: None,
    })
}

/// `EMPTY_PARAMETERS_SCHEMA`.
fn empty_parameters_schema() -> Map<String, Value> {
    let mut schema = Map::new();
    schema.insert("type".to_owned(), json!("object"));
    schema.insert("properties".to_owned(), json!({}));
    schema
}

fn parse_tool_choice(value: &Value, path: &Path, issues: &mut Issues) -> Option<ToolChoice> {
    let choice = match value {
        Value::String(choice) => match choice.as_str() {
            "auto" => Some(ToolChoice::Auto),
            "none" => Some(ToolChoice::None),
            "required" => Some(ToolChoice::Required),
            _ => None,
        },
        Value::Object(choice) if choice.get("type").and_then(Value::as_str) == Some("function") => {
            choice
                .get("function")
                .and_then(Value::as_object)
                .and_then(|function| function.get("name"))
                .and_then(Value::as_str)
                .filter(|name| !name.is_empty())
                .map(|name| ToolChoice::Tool {
                    name: name.to_owned(),
                })
        }
        _ => None,
    };
    if choice.is_none() {
        invalid_union(path, issues);
    }
    choice
}

fn parse_response_format(
    value: &Value,
    path: &Path,
    issues: &mut Issues,
) -> Option<ResponseFormat> {
    let format = object(Some(value), path, issues)?;
    let kind = format.get("type").and_then(Value::as_str);
    match kind {
        Some("text") => Some(ResponseFormat::Text),
        Some("json_object") => Some(ResponseFormat::JsonObject),
        Some("json_schema") => {
            let schema_path = at(path, PathSegment::Key("json_schema"));
            let json_schema = object(format.get("json_schema"), &schema_path, issues)?;
            let field = |name: &'static str| {
                (
                    json_schema.get(name),
                    at(&schema_path, PathSegment::Key(name)),
                )
            };
            let (value, name_path) = field("name");
            let name = non_empty_string(value, &name_path, issues);
            let (value, inner_path) = field("schema");
            let schema = optional(value, |value| record(Some(value), &inner_path, issues));
            let (value, strict_path) = field("strict");
            let strict = nullish(value, |value| boolean(Some(value), &strict_path, issues));
            Some(ResponseFormat::JsonSchema {
                name: name?.to_owned(),
                schema: schema?.cloned().unwrap_or_default(),
                strict: strict?,
            })
        }
        _ => {
            invalid_discriminator(path, "type", &RESPONSE_FORMAT_TYPES, issues);
            None
        }
    }
}

fn parse_stop(value: &Value, path: &Path, issues: &mut Issues) -> Option<Vec<String>> {
    let stop = match value {
        Value::String(stop) => Some(vec![stop.clone()]),
        Value::Array(items) => items
            .iter()
            .map(|item| item.as_str().map(str::to_owned))
            .collect(),
        _ => None,
    };
    if stop.is_none() {
        invalid_union(path, issues);
    }
    stop
}

fn parse_stream_options(value: &Value, path: &Path, issues: &mut Issues) -> Option<bool> {
    let options = object(Some(value), path, issues)?;
    let include_path = at(path, PathSegment::Key("include_usage"));
    match options.get("include_usage") {
        None => Some(false),
        Some(value) => boolean(Some(value), &include_path, issues),
    }
}
