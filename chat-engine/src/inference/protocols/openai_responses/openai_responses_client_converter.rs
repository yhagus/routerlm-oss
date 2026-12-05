use serde_json::{Map, Value, json};

use crate::inference::models::gateway_error::{ErrorOrigin, GatewayError, GatewayErrorCode};
use crate::inference::models::internal_format::{
    AssistantContentPart, FunctionTool, InferenceMessage, InferenceRequest, InferenceResponse,
    InferenceStreamEvent, Reasoning, ReasoningEffort, ResponseFormat, StopReason, StreamOptions,
    TextPart, TokenUsage, ToolCallPart, ToolChoice, UserContentPart,
};
use crate::inference::models::service_tier::service_tier_of_openai_client;
use crate::inference::protocols::client_protocol_converter::{
    ClientProtocolConverter, ClientStreamWriter, ParseRequestError, ResponseContext,
};
use crate::inference::protocols::openai_chat::openai_chat_client_converter::{
    OPENAI_CHAT_CLIENT_CONVERTER, empty_parameters_schema, image_source_of,
};
use crate::libs::models::js_json::{js_string, to_js_json};
use crate::libs::models::zod_issues::{
    Issues, Path, PathSegment, Union, array, array_of, at, boolean, invalid_discriminator, literal,
    non_empty_string, nullish, number, object, one_of, optional, positive_int, record, string,
};

const RESPONSE_ID_PREFIX: &str = "resp_";
const CONTENT_INDEX: u64 = 0;
const SEND_THE_CONVERSATION: &str =
    "the gateway is stateless, so send the whole conversation in `input`";
const SUPPORTED_INPUT_ITEMS: [&str; 4] = [
    "message",
    "reasoning",
    "function_call",
    "function_call_output",
];
const SUPPORTED_CONTENT_PARTS: [&str; 4] = ["input_text", "input_image", "output_text", "refusal"];
const MESSAGE_ROLES: [&str; 4] = ["user", "system", "developer", "assistant"];
const USER_PART_TYPES: [&str; 2] = ["input_text", "input_image"];
const ASSISTANT_PART_TYPES: [&str; 3] = ["output_text", "input_text", "refusal"];
const TOOL_CHOICE_MODES: [(&str, ToolChoice); 3] = [
    ("auto", ToolChoice::Auto),
    ("none", ToolChoice::None),
    ("required", ToolChoice::Required),
];
const FORMAT_TYPES: [&str; 3] = ["text", "json_object", "json_schema"];
const CLIENT_EFFORTS: [(&str, ReasoningEffort); 7] = [
    ("none", ReasoningEffort::None),
    ("minimal", ReasoningEffort::Minimal),
    ("low", ReasoningEffort::Low),
    ("medium", ReasoningEffort::Medium),
    ("high", ReasoningEffort::High),
    ("xhigh", ReasoningEffort::Xhigh),
    ("max", ReasoningEffort::Xhigh),
];

pub(crate) struct OpenAiResponsesClientConverter;

pub(crate) static OPENAI_RESPONSES_CLIENT_CONVERTER: OpenAiResponsesClientConverter =
    OpenAiResponsesClientConverter;

impl ClientProtocolConverter for OpenAiResponsesClientConverter {
    fn protocol(&self) -> &'static str {
        "openai-responses"
    }

    fn parse_request(&self, body: Option<&Value>) -> Result<InferenceRequest, ParseRequestError> {
        refuse_out_of_scope_features(body)?;
        let mut issues = Issues::default();
        let parsed = parse_request_schema(body, &mut issues);
        match parsed {
            Some(request) if issues.is_empty() => Ok(request),
            _ => Err(ParseRequestError::Refused(GatewayError::client(
                GatewayErrorCode::InvalidRequest,
                format!("Invalid request: {}", issues.prettify()),
            ))),
        }
    }

    fn write_response(
        &self,
        response: &InferenceResponse,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Value {
        let output: Vec<Value> = merge_text_parts(&response.content)
            .iter()
            .enumerate()
            .map(|(output_index, part)| {
                let id = output_item_id(context, output_item_type_of(part), output_index);
                match part {
                    AssistantContentPart::Text(part) => {
                        message_item(&id, ItemStatus::Completed, Some(&part.text))
                    }
                    AssistantContentPart::Reasoning { text, signature } => reasoning_item(
                        &id,
                        ItemStatus::Completed,
                        Some((text, signature.as_deref())),
                    ),
                    AssistantContentPart::ToolCall(call) => {
                        function_call_item(&id, ItemStatus::Completed, call)
                    }
                }
            })
            .collect();
        let ending = ResponseEnding {
            stop_reason: response.stop_reason,
            usage: response.usage,
        };
        response_object(request, context, output, Some(&ending))
    }

    fn start_stream(
        &self,
        request: &InferenceRequest,
        context: &ResponseContext,
    ) -> Box<dyn ClientStreamWriter> {
        Box::new(OpenAiResponsesStreamWriter {
            items: ResponseEventWriter {
                request: request.clone(),
                context: context.clone(),
                sequence_number: 0,
                open: None,
                finished_items: Vec::new(),
            },
            stop_reason: StopReason::End,
            usage: TokenUsage::default(),
        })
    }

    fn write_error(&self, error: &GatewayError) -> Value {
        OPENAI_CHAT_CLIENT_CONVERTER.write_error(error)
    }

    fn write_stream_error(&self, error: &GatewayError) -> String {
        named_event(
            "error",
            &json!({
                "type": "error",
                "code": error.code.as_str(),
                "message": error.message,
                "param": null,
            }),
        )
    }
}

fn named_event(name: &str, data: &Value) -> String {
    format!("event: {name}\ndata: {}\n\n", to_js_json(data))
}

fn unsupported(feature: &str) -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::InvalidRequest,
        format!("Not supported: {feature}"),
    )
}

fn refuse_out_of_scope_features(body: Option<&Value>) -> Result<(), ParseRequestError> {
    let Some(Value::Object(body)) = body else {
        return Ok(());
    };
    let tools = body.get("tools");
    let has_loose_tools = tools.is_none_or(|tools| {
        tools
            .as_array()
            .is_some_and(|items| items.iter().all(Value::is_object))
    });
    if !has_loose_tools {
        return Ok(());
    }
    let is_set = |name: &str| body.get(name).is_some_and(|value| !value.is_null());
    let is_true = |name: &str| body.get(name) == Some(&Value::Bool(true));
    if is_true("store") {
        return Err(refused(&format!(
            "stored responses (`store: true`); {SEND_THE_CONVERSATION}"
        )));
    }
    if is_set("previous_response_id") {
        return Err(refused(&format!(
            "`previous_response_id`; {SEND_THE_CONVERSATION}"
        )));
    }
    if is_set("conversation") {
        return Err(refused(&format!(
            "stored conversations (`conversation`); {SEND_THE_CONVERSATION}"
        )));
    }
    if is_true("background") {
        return Err(refused("background mode (`background`)"));
    }
    if is_set("prompt") {
        return Err(refused("stored prompts (`prompt`)"));
    }
    let other_tool = tools
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|tool| tool.get("type"))
        .find(|kind| kind.and_then(Value::as_str) != Some("function"));
    if let Some(kind) = other_tool {
        return Err(refused(&format!(
            "tools of type `{}`; only function tools are supported",
            js_string(kind)
        )));
    }
    for item in body
        .get("input")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        refuse_unsupported_item(item)?;
    }
    Ok(())
}

fn refuse_unsupported_item(item: &Value) -> Result<(), ParseRequestError> {
    if item.is_null() {
        return Err(ParseRequestError::Crashed(
            "Cannot read properties of null (reading 'type')",
        ));
    }
    let kind = item.get("type").and_then(Value::as_str);
    if let Some(kind) = kind
        && !SUPPORTED_INPUT_ITEMS.contains(&kind)
    {
        return Err(refused(&format!("input items of type `{kind}`")));
    }
    if kind == Some("reasoning") {
        return Ok(());
    }
    let parts_field = if kind == Some("function_call_output") {
        "output"
    } else {
        "content"
    };
    let Some(parts) = item
        .get(parts_field)
        .and_then(Value::as_array)
        .filter(|parts| parts.iter().all(Value::is_object))
    else {
        return Ok(());
    };
    for part in parts {
        let part_type = part.get("type").and_then(Value::as_str);
        if let Some(part_type) = part_type
            && !SUPPORTED_CONTENT_PARTS.contains(&part_type)
        {
            return Err(refused(&format!("content parts of type `{part_type}`")));
        }
        if part_type == Some("input_image") && part.get("image_url").is_none_or(Value::is_null) {
            return Err(refused(
                "images by `file_id`; send an `image_url` (a URL or a data URL)",
            ));
        }
    }
    Ok(())
}

fn refused(feature: &str) -> ParseRequestError {
    ParseRequestError::Refused(unsupported(feature))
}

fn parse_request_schema(body: Option<&Value>, issues: &mut Issues) -> Option<InferenceRequest> {
    let root: Path = Vec::new();
    let body = object(body, &root, issues)?;
    let field = |name: &'static str| (body.get(name), at(&root, PathSegment::Key(name)));

    let (value, path) = field("model");
    let model = non_empty_string(value, &path, issues);
    let (value, path) = field("instructions");
    let instructions = nullish(value, |value| string(Some(value), &path, issues));
    let (value, path) = field("input");
    let input = parse_input(value, &path, issues);
    let (value, path) = field("tools");
    let tools = optional(value, |value| parse_tools(value, &path, issues));
    let (value, path) = field("tool_choice");
    let tool_choice = optional(value, |value| parse_tool_choice(value, &path, issues));
    let (value, path) = field("parallel_tool_calls");
    let parallel_tool_calls = nullish(value, |value| boolean(Some(value), &path, issues));
    let (value, path) = field("text");
    let text_format = optional(value, |value| parse_text(value, &path, issues));
    let (value, path) = field("reasoning");
    let effort = nullish(value, |value| parse_reasoning(value, &path, issues));
    let (value, path) = field("max_output_tokens");
    let max_output_tokens = nullish(value, |value| positive_int(Some(value), &path, issues));
    let (value, path) = field("temperature");
    let temperature = nullish(value, |value| {
        number(Some(value), (Some(0.0), Some(2.0)), &path, issues)
    });
    let (value, path) = field("top_p");
    let top_p = nullish(value, |value| {
        number(Some(value), (Some(0.0), Some(1.0)), &path, issues)
    });
    let (value, path) = field("prompt_cache_key");
    let prompt_cache_key = nullish(value, |value| non_empty_string(Some(value), &path, issues));
    let (value, path) = field("service_tier");
    let service_tier = nullish(value, |value| string(Some(value), &path, issues));
    let (value, path) = field("stream");
    let stream = nullish(value, |value| boolean(Some(value), &path, issues));

    if !issues.is_empty() {
        return None;
    }
    let mut system = Vec::new();
    if let Some(instructions) = instructions.flatten().filter(|text| !text.is_empty()) {
        system.push(TextPart::new(instructions));
    }
    let mut messages = Vec::new();
    for item in input? {
        match item {
            InputItem::Instruction(parts) => system.extend(parts),
            conversation => append_item(&mut messages, conversation),
        }
    }
    Some(InferenceRequest {
        model: model?.to_owned(),
        system,
        messages,
        tools: tools.flatten().unwrap_or_default(),
        tool_choice: tool_choice.flatten(),
        parallel_tool_calls: parallel_tool_calls.flatten(),
        response_format: text_format.flatten().flatten(),
        reasoning: effort.flatten().flatten().map(|effort| Reasoning {
            effort: Some(effort),
            budget_tokens: None,
        }),
        max_output_tokens: max_output_tokens.flatten(),
        temperature: temperature.flatten(),
        top_p: top_p.flatten(),
        stop_sequences: None,
        service_tier: service_tier_of_openai_client(service_tier.flatten()),
        prompt_cache_key: prompt_cache_key.flatten().map(str::to_owned),
        stream: (stream.flatten() == Some(true)).then_some(StreamOptions {
            includes_usage: true,
        }),
    })
}

enum InputItem {
    Instruction(Vec<TextPart>),
    User(Vec<UserContentPart>),
    Assistant(Vec<AssistantContentPart>),
    FunctionCallOutput {
        call_id: String,
        output: Vec<UserContentPart>,
    },
}

fn parse_input(value: Option<&Value>, path: &Path, issues: &mut Issues) -> Option<Vec<InputItem>> {
    let mut union = Union::default();
    if let Some(text) = union.try_option(|issues| string(value, path, issues)) {
        return Some(vec![InputItem::User(vec![UserContentPart::Text(
            TextPart::new(text),
        )])]);
    }
    let items = union.try_option(|issues| {
        let items = array_of(value, path, issues, input_item)?;
        if items.is_empty() {
            issues.add_failed_check(path, "Too small: expected array to have >=1 items");
            return None;
        }
        Some(items)
    });
    if items.is_none() {
        union.fail(path, issues);
    }
    items
}

fn input_item(value: &Value, path: &Path, issues: &mut Issues) -> Option<InputItem> {
    let mut union = Union::default();
    let item = union
        .try_option(|issues| message_input_item(value, path, issues))
        .or_else(|| union.try_option(|issues| reasoning_input_item(value, path, issues)))
        .or_else(|| union.try_option(|issues| function_call_input_item(value, path, issues)))
        .or_else(|| {
            union.try_option(|issues| function_call_output_input_item(value, path, issues))
        });
    if item.is_none() {
        union.fail(path, issues);
    }
    item
}

fn key(path: &Path, name: &'static str) -> Path {
    at(path, PathSegment::Key(name))
}

fn message_input_item(value: &Value, path: &Path, issues: &mut Issues) -> Option<InputItem> {
    let item = object(Some(value), path, issues)?;
    let role = item.get("role").and_then(Value::as_str);
    let Some(role) = role.filter(|role| MESSAGE_ROLES.contains(role)) else {
        invalid_discriminator(path, "role", &MESSAGE_ROLES, issues);
        return None;
    };
    let type_path = key(path, "type");
    let is_message = optional(item.get("type"), |kind| {
        literal(Some(kind), "message", &type_path, issues).then_some(())
    });
    let content_path = key(path, "content");
    let content = item.get("content");
    let parsed = match role {
        "user" => user_content(content, &content_path, issues).map(InputItem::User),
        "assistant" => assistant_content(content, &content_path, issues).map(InputItem::Assistant),
        _ => instruction_content(content, &content_path, issues).map(InputItem::Instruction),
    };
    is_message?;
    parsed
}

fn user_content(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<Vec<UserContentPart>> {
    let mut union = Union::default();
    if let Some(text) = union.try_option(|issues| string(value, path, issues)) {
        return Some(vec![UserContentPart::Text(TextPart::new(text))]);
    }
    let parts = union.try_option(|issues| array_of(value, path, issues, user_part));
    if parts.is_none() {
        union.fail(path, issues);
    }
    parts
}

fn user_part(value: &Value, path: &Path, issues: &mut Issues) -> Option<UserContentPart> {
    let part = object(Some(value), path, issues)?;
    match part.get("type").and_then(Value::as_str) {
        Some("input_text") => string(part.get("text"), &key(path, "text"), issues)
            .map(|text| UserContentPart::Text(TextPart::new(text))),
        Some("input_image") => {
            non_empty_string(part.get("image_url"), &key(path, "image_url"), issues).map(|url| {
                UserContentPart::Image {
                    source: image_source_of(url),
                    cache_marker: None,
                }
            })
        }
        _ => {
            invalid_discriminator(path, "type", &USER_PART_TYPES, issues);
            None
        }
    }
}

fn instruction_content(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<Vec<TextPart>> {
    let mut union = Union::default();
    if let Some(text) = union.try_option(|issues| string(value, path, issues)) {
        return Some(vec![TextPart::new(text)]);
    }
    let parts = union.try_option(|issues| array_of(value, path, issues, input_text_part));
    if parts.is_none() {
        union.fail(path, issues);
    }
    parts
}

fn input_text_part(value: &Value, path: &Path, issues: &mut Issues) -> Option<TextPart> {
    let part = object(Some(value), path, issues)?;
    let is_input_text = literal(part.get("type"), "input_text", &key(path, "type"), issues);
    let text = string(part.get("text"), &key(path, "text"), issues);
    is_input_text.then_some(TextPart::new(text?))
}

fn assistant_content(
    value: Option<&Value>,
    path: &Path,
    issues: &mut Issues,
) -> Option<Vec<AssistantContentPart>> {
    let mut union = Union::default();
    if let Some(text) = union.try_option(|issues| string(value, path, issues)) {
        return Some(vec![AssistantContentPart::Text(TextPart::new(text))]);
    }
    let parts = union.try_option(|issues| array_of(value, path, issues, assistant_part));
    if parts.is_none() {
        union.fail(path, issues);
    }
    parts
}

fn assistant_part(value: &Value, path: &Path, issues: &mut Issues) -> Option<AssistantContentPart> {
    let part = object(Some(value), path, issues)?;
    let text_field = match part.get("type").and_then(Value::as_str) {
        Some("output_text" | "input_text") => "text",
        Some("refusal") => "refusal",
        _ => {
            invalid_discriminator(path, "type", &ASSISTANT_PART_TYPES, issues);
            return None;
        }
    };
    string(part.get(text_field), &key(path, text_field), issues)
        .map(|text| AssistantContentPart::Text(TextPart::new(text)))
}

fn reasoning_input_item(value: &Value, path: &Path, issues: &mut Issues) -> Option<InputItem> {
    let item = object(Some(value), path, issues)?;
    let is_reasoning = literal(item.get("type"), "reasoning", &key(path, "type"), issues);
    let summary_path = key(path, "summary");
    let summary = optional(item.get("summary"), |value| {
        array_of(Some(value), &summary_path, issues, reasoning_text)
    });
    let content_path = key(path, "content");
    let content = nullish(item.get("content"), |value| {
        array_of(Some(value), &content_path, issues, reasoning_text)
    });
    let encrypted_path = key(path, "encrypted_content");
    let encrypted_content = nullish(item.get("encrypted_content"), |value| {
        string(Some(value), &encrypted_path, issues)
    });
    let (summary, content, encrypted_content) = (summary?, content?, encrypted_content?);
    if !is_reasoning {
        return None;
    }
    let texts = content
        .filter(|texts| !texts.is_empty())
        .or(summary)
        .unwrap_or_default();
    Some(InputItem::Assistant(vec![
        AssistantContentPart::Reasoning {
            text: texts.join("\n\n"),
            signature: encrypted_content
                .filter(|signature| !signature.is_empty())
                .map(str::to_owned),
        },
    ]))
}

fn reasoning_text(value: &Value, path: &Path, issues: &mut Issues) -> Option<String> {
    let text = object(Some(value), path, issues)?;
    string(text.get("text"), &key(path, "text"), issues).map(str::to_owned)
}

fn function_call_input_item(value: &Value, path: &Path, issues: &mut Issues) -> Option<InputItem> {
    let item = object(Some(value), path, issues)?;
    let is_function_call = literal(
        item.get("type"),
        "function_call",
        &key(path, "type"),
        issues,
    );
    let call_id = non_empty_string(item.get("call_id"), &key(path, "call_id"), issues);
    let name = non_empty_string(item.get("name"), &key(path, "name"), issues);
    let arguments = string(item.get("arguments"), &key(path, "arguments"), issues);
    let (call_id, name, arguments) = (call_id?, name?, arguments?);
    is_function_call.then(|| {
        InputItem::Assistant(vec![AssistantContentPart::ToolCall(ToolCallPart {
            id: call_id.to_owned(),
            name: name.to_owned(),
            arguments: arguments.to_owned(),
        })])
    })
}

fn function_call_output_input_item(
    value: &Value,
    path: &Path,
    issues: &mut Issues,
) -> Option<InputItem> {
    let item = object(Some(value), path, issues)?;
    let is_output = literal(
        item.get("type"),
        "function_call_output",
        &key(path, "type"),
        issues,
    );
    let call_id = non_empty_string(item.get("call_id"), &key(path, "call_id"), issues);
    let output = user_content(item.get("output"), &key(path, "output"), issues);
    let (call_id, output) = (call_id?, output?);
    is_output.then(|| InputItem::FunctionCallOutput {
        call_id: call_id.to_owned(),
        output,
    })
}

fn append_item(messages: &mut Vec<InferenceMessage>, item: InputItem) {
    let parts = match item {
        InputItem::User(content) => {
            messages.push(InferenceMessage::User { content });
            return;
        }
        InputItem::FunctionCallOutput { call_id, output } => {
            messages.push(InferenceMessage::Tool {
                tool_call_id: call_id,
                content: output,
            });
            return;
        }
        InputItem::Assistant(parts) => parts,
        InputItem::Instruction(_) => return,
    };
    if let Some(InferenceMessage::Assistant { content }) = messages.last_mut() {
        content.extend(parts);
    } else {
        messages.push(InferenceMessage::Assistant { content: parts });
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
    let has_type = literal(value, "function", &type_path, issues);
    let (value, name_path) = field("name");
    let name = non_empty_string(value, &name_path, issues);
    let (value, description_path) = field("description");
    let description = nullish(value, |value| {
        string(Some(value), &description_path, issues)
    });
    let (value, parameters_path) = field("parameters");
    let parameters = nullish(value, |value| record(Some(value), &parameters_path, issues));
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

fn parse_tool_choice(value: &Value, path: &Path, issues: &mut Issues) -> Option<ToolChoice> {
    let mut union = Union::default();
    if let Some(choice) =
        union.try_option(|issues| one_of(Some(value), &TOOL_CHOICE_MODES, path, issues))
    {
        return Some(choice);
    }
    let choice = union.try_option(|issues| {
        let choice = object(Some(value), path, issues)?;
        let is_function = literal(choice.get("type"), "function", &key(path, "type"), issues);
        let name = non_empty_string(choice.get("name"), &key(path, "name"), issues)?;
        is_function.then(|| ToolChoice::Tool {
            name: name.to_owned(),
        })
    });
    if choice.is_none() {
        union.fail(path, issues);
    }
    choice
}

fn parse_text(value: &Value, path: &Path, issues: &mut Issues) -> Option<Option<ResponseFormat>> {
    let text = object(Some(value), path, issues)?;
    let format_path = at(path, PathSegment::Key("format"));
    optional(text.get("format"), |value| {
        parse_format(value, &format_path, issues)
    })
}

fn parse_format(value: &Value, path: &Path, issues: &mut Issues) -> Option<ResponseFormat> {
    let format = object(Some(value), path, issues)?;
    match format.get("type").and_then(Value::as_str) {
        Some("text") => Some(ResponseFormat::Text),
        Some("json_object") => Some(ResponseFormat::JsonObject),
        Some("json_schema") => {
            let field = |name: &'static str| (format.get(name), at(path, PathSegment::Key(name)));
            let (value, name_path) = field("name");
            let name = non_empty_string(value, &name_path, issues);
            let (value, schema_path) = field("schema");
            let schema = record(value, &schema_path, issues);
            let (value, strict_path) = field("strict");
            let strict = nullish(value, |value| boolean(Some(value), &strict_path, issues));
            Some(ResponseFormat::JsonSchema {
                name: name?.to_owned(),
                schema: schema?.clone(),
                strict: strict?,
            })
        }
        _ => {
            invalid_discriminator(path, "type", &FORMAT_TYPES, issues);
            None
        }
    }
}

fn parse_reasoning(
    value: &Value,
    path: &Path,
    issues: &mut Issues,
) -> Option<Option<ReasoningEffort>> {
    let reasoning = object(Some(value), path, issues)?;
    let effort_path = at(path, PathSegment::Key("effort"));
    nullish(reasoning.get("effort"), |value| {
        one_of(Some(value), &CLIENT_EFFORTS, &effort_path, issues)
    })
}

fn merge_text_parts(content: &[AssistantContentPart]) -> Vec<AssistantContentPart> {
    let mut merged: Vec<AssistantContentPart> = Vec::with_capacity(content.len());
    for part in content {
        if let (AssistantContentPart::Text(part), Some(AssistantContentPart::Text(previous))) =
            (part, merged.last_mut())
        {
            previous.text.push_str(&part.text);
            previous.cache_marker = None;
        } else {
            merged.push(part.clone());
        }
    }
    merged
}

#[derive(Clone, Copy)]
enum OutputItemType {
    Message,
    Reasoning,
    FunctionCall,
}

impl OutputItemType {
    fn id_prefix(self) -> &'static str {
        match self {
            Self::Message => "msg_",
            Self::Reasoning => "rs_",
            Self::FunctionCall => "fc_",
        }
    }
}

fn output_item_type_of(part: &AssistantContentPart) -> OutputItemType {
    match part {
        AssistantContentPart::Text(_) => OutputItemType::Message,
        AssistantContentPart::Reasoning { .. } => OutputItemType::Reasoning,
        AssistantContentPart::ToolCall(_) => OutputItemType::FunctionCall,
    }
}

fn output_item_id(
    context: &ResponseContext,
    item_type: OutputItemType,
    output_index: usize,
) -> String {
    format!(
        "{}{}_{output_index}",
        item_type.id_prefix(),
        context.request_id
    )
}

#[derive(Clone, Copy)]
enum ItemStatus {
    InProgress,
    Completed,
}

impl ItemStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::InProgress => "in_progress",
            Self::Completed => "completed",
        }
    }
}

fn message_item(id: &str, status: ItemStatus, text: Option<&str>) -> Value {
    let content: Vec<Value> = text.map(output_text_part).into_iter().collect();
    json!({
        "id": id,
        "type": "message",
        "status": status.as_str(),
        "role": "assistant",
        "content": content,
    })
}

fn output_text_part(text: &str) -> Value {
    json!({ "type": "output_text", "text": text, "annotations": [], "logprobs": [] })
}

fn reasoning_item(id: &str, status: ItemStatus, reasoning: Option<(&str, Option<&str>)>) -> Value {
    let content: Vec<Value> = reasoning
        .map(|(text, _)| reasoning_text_part(text))
        .into_iter()
        .collect();
    let mut item = json!({
        "id": id,
        "type": "reasoning",
        "status": status.as_str(),
        "summary": [],
        "content": content,
    });
    let signature = reasoning
        .and_then(|(_, signature)| signature)
        .filter(|signature| !signature.is_empty());
    if let (Some(signature), Value::Object(fields)) = (signature, &mut item) {
        fields.insert("encrypted_content".to_owned(), json!(signature));
    }
    item
}

fn reasoning_text_part(text: &str) -> Value {
    json!({ "type": "reasoning_text", "text": text })
}

fn function_call_item(id: &str, status: ItemStatus, call: &ToolCallPart) -> Value {
    json!({
        "id": id,
        "type": "function_call",
        "status": status.as_str(),
        "call_id": call.id,
        "name": call.name,
        "arguments": call.arguments,
    })
}

struct ResponseEnding {
    stop_reason: StopReason,
    usage: TokenUsage,
}

fn incomplete_reason_of(stop_reason: StopReason) -> Option<&'static str> {
    match stop_reason {
        StopReason::MaxTokens => Some("max_output_tokens"),
        StopReason::ContentFilter => Some("content_filter"),
        _ => None,
    }
}

fn response_status_of(ending: Option<&ResponseEnding>) -> &'static str {
    match ending {
        None => "in_progress",
        Some(ending) if incomplete_reason_of(ending.stop_reason).is_none() => "completed",
        Some(_) => "incomplete",
    }
}

fn response_object(
    request: &InferenceRequest,
    context: &ResponseContext,
    output: Vec<Value>,
    ending: Option<&ResponseEnding>,
) -> Value {
    let incomplete_details = ending
        .and_then(|ending| incomplete_reason_of(ending.stop_reason))
        .map_or(Value::Null, |reason| json!({ "reason": reason }));
    let tools: Vec<Value> = request
        .tools
        .iter()
        .map(|tool| {
            json!({
                "type": "function",
                "name": tool.name,
                "description": tool.description,
                "parameters": tool.parameters,
                "strict": tool.strict,
            })
        })
        .collect();
    json!({
        "id": format!("{RESPONSE_ID_PREFIX}{}", context.request_id),
        "object": "response",
        "created_at": context.created_at.unix_timestamp(),
        "status": response_status_of(ending),
        "error": null,
        "incomplete_details": incomplete_details,
        "instructions": null,
        "metadata": {},
        "model": context.model_name,
        "output": output,
        "parallel_tool_calls": request.parallel_tool_calls.unwrap_or(true),
        "temperature": request.temperature,
        "tool_choice": write_tool_choice(request.tool_choice.as_ref()),
        "tools": tools,
        "top_p": request.top_p,
        "max_output_tokens": request.max_output_tokens,
        "previous_response_id": null,
        "reasoning": {
            "effort": request.reasoning.and_then(|reasoning| reasoning.effort).map(ReasoningEffort::as_str),
            "summary": null,
        },
        "store": false,
        "text": { "format": write_response_format(request.response_format.as_ref()) },
        "truncation": "disabled",
        "usage": ending.map_or(Value::Null, |ending| write_usage(&ending.usage)),
    })
}

fn write_tool_choice(choice: Option<&ToolChoice>) -> Value {
    match choice {
        None | Some(ToolChoice::Auto) => json!("auto"),
        Some(ToolChoice::None) => json!("none"),
        Some(ToolChoice::Required) => json!("required"),
        Some(ToolChoice::Tool { name }) => json!({ "type": "function", "name": name }),
    }
}

fn write_response_format(format: Option<&ResponseFormat>) -> Value {
    match format {
        None | Some(ResponseFormat::Text) => json!({ "type": "text" }),
        Some(ResponseFormat::JsonObject) => json!({ "type": "json_object" }),
        Some(ResponseFormat::JsonSchema {
            name,
            schema,
            strict,
        }) => json!({
            "type": "json_schema",
            "name": name,
            "schema": schema,
            "strict": strict,
        }),
    }
}

fn write_usage(usage: &TokenUsage) -> Value {
    let cache_read_tokens = usage.cache_read_tokens.unwrap_or(0.0);
    let cache_write_tokens = usage.cache_write_tokens.unwrap_or(0.0);
    let input_tokens = usage.input_tokens.unwrap_or(0.0) + cache_read_tokens + cache_write_tokens;
    let output_tokens = usage.output_tokens.unwrap_or(0.0);
    json!({
        "input_tokens": input_tokens,
        "input_tokens_details": {
            "cached_tokens": cache_read_tokens,
            "cache_write_tokens": cache_write_tokens,
        },
        "output_tokens": output_tokens,
        "output_tokens_details": { "reasoning_tokens": usage.reasoning_tokens.unwrap_or(0.0) },
        "total_tokens": input_tokens + output_tokens,
    })
}

struct OpenAiResponsesStreamWriter {
    items: ResponseEventWriter,
    stop_reason: StopReason,
    usage: TokenUsage,
}

impl ClientStreamWriter for OpenAiResponsesStreamWriter {
    fn start(&mut self) -> String {
        let created = self.items.lifecycle_event("response.created", None);
        created + &self.items.lifecycle_event("response.in_progress", None)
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
            content => self.items.write(content),
        }
    }

    fn end(&mut self) -> String {
        let closing = self.items.close_open_item();
        let ending = ResponseEnding {
            stop_reason: self.stop_reason,
            usage: self.usage,
        };
        let lifecycle_type = if response_status_of(Some(&ending)) == "completed" {
            "response.completed"
        } else {
            "response.incomplete"
        };
        closing + &self.items.lifecycle_event(lifecycle_type, Some(&ending))
    }
}

struct ItemPosition {
    id: String,
    output_index: usize,
}

enum OpenItemKind {
    Message {
        text: String,
    },
    Reasoning {
        text: String,
        signature: Option<String>,
    },
    FunctionCall {
        tool_index: f64,
        call: ToolCallPart,
    },
}

struct OpenItem {
    position: ItemPosition,
    kind: OpenItemKind,
}

struct ResponseEventWriter {
    request: InferenceRequest,
    context: ResponseContext,
    sequence_number: u64,
    open: Option<OpenItem>,
    finished_items: Vec<Value>,
}

impl ResponseEventWriter {
    fn lifecycle_event(&mut self, event_type: &str, ending: Option<&ResponseEnding>) -> String {
        let output = if ending.is_some() {
            self.finished_items.clone()
        } else {
            Vec::new()
        };
        let response = response_object(&self.request, &self.context, output, ending);
        self.event(event_type, json!({ "response": response }))
    }

    fn write(&mut self, event: &InferenceStreamEvent) -> Result<String, GatewayError> {
        Ok(match event {
            InferenceStreamEvent::TextDelta { text } => {
                let written = self.open_message();
                let position = self.content_position();
                if let Some(OpenItem {
                    kind: OpenItemKind::Message { text: open_text },
                    ..
                }) = &mut self.open
                {
                    open_text.push_str(text);
                }
                written
                    + &self.event(
                        "response.output_text.delta",
                        with_fields(position, json!({ "delta": text, "logprobs": [] })),
                    )
            }
            InferenceStreamEvent::ReasoningDelta { text } => {
                let written = self.open_unsigned_reasoning();
                let position = self.content_position();
                if let Some(OpenItem {
                    kind:
                        OpenItemKind::Reasoning {
                            text: open_text, ..
                        },
                    ..
                }) = &mut self.open
                {
                    open_text.push_str(text);
                }
                written
                    + &self.event(
                        "response.reasoning_text.delta",
                        with_fields(position, json!({ "delta": text })),
                    )
            }
            InferenceStreamEvent::ReasoningSignature { signature } => {
                let written = self.open_unsigned_reasoning();
                if let Some(OpenItem {
                    kind:
                        OpenItemKind::Reasoning {
                            signature: open_signature,
                            ..
                        },
                    ..
                }) = &mut self.open
                {
                    *open_signature = Some(signature.clone());
                }
                written
            }
            InferenceStreamEvent::ToolCallStart { index, id, name } => {
                self.start_function_call(*index, id, name)
            }
            InferenceStreamEvent::ToolCallDelta {
                index,
                arguments_delta,
            } => {
                let Some(OpenItem {
                    position,
                    kind: OpenItemKind::FunctionCall { tool_index, call },
                }) = &mut self.open
                else {
                    return Err(interleaved_tool_calls());
                };
                if tool_index != index {
                    return Err(interleaved_tool_calls());
                }
                call.arguments.push_str(arguments_delta);
                let fields = json!({
                    "item_id": position.id,
                    "output_index": position.output_index,
                    "delta": arguments_delta,
                });
                self.event("response.function_call_arguments.delta", fields)
            }
            InferenceStreamEvent::Finish { .. } | InferenceStreamEvent::Usage(_) => String::new(),
        })
    }

    fn close_open_item(&mut self) -> String {
        let Some(OpenItem { position, kind }) = self.open.take() else {
            return String::new();
        };
        let content_position = content_position_of(&position);
        let (written, done) = match kind {
            OpenItemKind::Message { text } => {
                let written = self.event(
                    "response.output_text.done",
                    with_fields(
                        content_position.clone(),
                        json!({ "text": text, "logprobs": [] }),
                    ),
                ) + &self.event(
                    "response.content_part.done",
                    with_fields(content_position, json!({ "part": output_text_part(&text) })),
                );
                (
                    written,
                    message_item(&position.id, ItemStatus::Completed, Some(&text)),
                )
            }
            OpenItemKind::Reasoning { text, signature } => {
                let written = self.event(
                    "response.reasoning_text.done",
                    with_fields(content_position.clone(), json!({ "text": text })),
                ) + &self.event(
                    "response.content_part.done",
                    with_fields(
                        content_position,
                        json!({ "part": reasoning_text_part(&text) }),
                    ),
                );
                let done = reasoning_item(
                    &position.id,
                    ItemStatus::Completed,
                    Some((&text, signature.as_deref())),
                );
                (written, done)
            }
            OpenItemKind::FunctionCall { call, .. } => {
                let written = self.event(
                    "response.function_call_arguments.done",
                    json!({
                        "item_id": position.id,
                        "output_index": position.output_index,
                        "arguments": call.arguments,
                    }),
                );
                (
                    written,
                    function_call_item(&position.id, ItemStatus::Completed, &call),
                )
            }
        };
        self.finished_items.push(done.clone());
        written
            + &self.event(
                "response.output_item.done",
                json!({ "output_index": position.output_index, "item": done }),
            )
    }

    fn open_message(&mut self) -> String {
        if matches!(
            self.open,
            Some(OpenItem {
                kind: OpenItemKind::Message { .. },
                ..
            })
        ) {
            return String::new();
        }
        let closing = self.close_open_item();
        let position = self.next_position(OutputItemType::Message);
        let added = self.item_added(
            &position,
            message_item(&position.id, ItemStatus::InProgress, None),
        );
        let part_added = self.event(
            "response.content_part.added",
            with_fields(
                content_position_of(&position),
                json!({ "part": output_text_part("") }),
            ),
        );
        self.open = Some(OpenItem {
            position,
            kind: OpenItemKind::Message {
                text: String::new(),
            },
        });
        closing + &added + &part_added
    }

    fn open_unsigned_reasoning(&mut self) -> String {
        if matches!(
            self.open,
            Some(OpenItem {
                kind: OpenItemKind::Reasoning {
                    signature: None,
                    ..
                },
                ..
            })
        ) {
            return String::new();
        }
        let closing = self.close_open_item();
        let position = self.next_position(OutputItemType::Reasoning);
        let added = self.item_added(
            &position,
            reasoning_item(&position.id, ItemStatus::InProgress, None),
        );
        let part_added = self.event(
            "response.content_part.added",
            with_fields(
                content_position_of(&position),
                json!({ "part": reasoning_text_part("") }),
            ),
        );
        self.open = Some(OpenItem {
            position,
            kind: OpenItemKind::Reasoning {
                text: String::new(),
                signature: None,
            },
        });
        closing + &added + &part_added
    }

    fn start_function_call(&mut self, tool_index: f64, id: &str, name: &str) -> String {
        let closing = self.close_open_item();
        let position = self.next_position(OutputItemType::FunctionCall);
        let call = ToolCallPart {
            id: id.to_owned(),
            name: name.to_owned(),
            arguments: String::new(),
        };
        let added = self.item_added(
            &position,
            function_call_item(&position.id, ItemStatus::InProgress, &call),
        );
        self.open = Some(OpenItem {
            position,
            kind: OpenItemKind::FunctionCall { tool_index, call },
        });
        closing + &added
    }

    fn next_position(&self, item_type: OutputItemType) -> ItemPosition {
        let output_index = self.finished_items.len();
        ItemPosition {
            id: output_item_id(&self.context, item_type, output_index),
            output_index,
        }
    }

    fn item_added(&mut self, position: &ItemPosition, item: Value) -> String {
        self.event(
            "response.output_item.added",
            json!({ "output_index": position.output_index, "item": item }),
        )
    }

    fn content_position(&self) -> Value {
        self.open
            .as_ref()
            .map_or(Value::Null, |item| content_position_of(&item.position))
    }

    fn event(&mut self, event_type: &str, fields: Value) -> String {
        let mut data = Map::new();
        data.insert("type".to_owned(), json!(event_type));
        if let Value::Object(fields) = fields {
            data.extend(fields);
        }
        data.insert("sequence_number".to_owned(), json!(self.sequence_number));
        self.sequence_number += 1;
        named_event(event_type, &Value::Object(data))
    }
}

fn content_position_of(position: &ItemPosition) -> Value {
    json!({
        "item_id": position.id,
        "output_index": position.output_index,
        "content_index": CONTENT_INDEX,
    })
}

fn with_fields(position: Value, fields: Value) -> Value {
    let mut merged = match position {
        Value::Object(position) => position,
        _ => Map::new(),
    };
    if let Value::Object(fields) = fields {
        merged.extend(fields);
    }
    Value::Object(merged)
}

fn interleaved_tool_calls() -> GatewayError {
    GatewayError::new(
        GatewayErrorCode::UpstreamError,
        "The upstream interleaved tool call arguments",
        ErrorOrigin::Upstream,
    )
}
