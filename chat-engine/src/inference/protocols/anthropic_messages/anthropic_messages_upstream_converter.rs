//! Anthropic Messages toward an upstream, the counterpart of
//! `src/inference/protocols/anthropic-messages/anthropic-messages-upstream-converter.ts`.
//! Keys are written in Nest's order, so the body is byte-identical to Nest's
//! (ADR 0043); the pinned `anthropic-version` and the thinking rules are
//! Provider requirements (ADR 0046).

use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, CacheMarker, FunctionTool, ImageSource, InferenceMessage,
    InferenceRequest, InferenceResponse, Reasoning, ReasoningEffort, ResponseFormat, TextPart,
    ToolCallPart, ToolChoice, UserContentPart,
};
use crate::inference::protocols::anthropic_messages::anthropic_messages_response::{
    MessagesStreamParser, parse_messages_response,
};
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamStreamParser,
    UpstreamTarget, UpstreamWriteError,
};
use crate::libs::models::js_json::to_js_json;
use crate::usage::models::usage_job::SentParameters;

const MESSAGES_PATH: &str = "/v1/messages";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const DEFAULT_MAX_OUTPUT_TOKENS: f64 = 8192.0;

pub(crate) struct AnthropicMessagesUpstreamConverter;

pub(crate) static ANTHROPIC_MESSAGES_UPSTREAM_CONVERTER: AnthropicMessagesUpstreamConverter =
    AnthropicMessagesUpstreamConverter;

/// A message as Anthropic takes it: consecutive turns of one role are one.
struct MessageParam {
    role: &'static str,
    content: Vec<Value>,
}

impl UpstreamProtocolConverter for AnthropicMessagesUpstreamConverter {
    fn protocol(&self) -> &'static str {
        "anthropic-messages"
    }

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError> {
        let max_tokens = request
            .max_output_tokens
            .or(target.max_output_tokens)
            .unwrap_or(DEFAULT_MAX_OUTPUT_TOKENS);
        let mut body = Map::new();
        body.insert("model".to_owned(), json!(target.upstream_model_id));
        body.insert("max_tokens".to_owned(), json!(max_tokens));
        let system = write_text_blocks(&request.system);
        if !system.is_empty() {
            body.insert("system".to_owned(), Value::Array(system));
        }
        body.insert("messages".to_owned(), write_messages(&request.messages)?);
        if !request.tools.is_empty() {
            body.insert(
                "tools".to_owned(),
                Value::Array(request.tools.iter().map(write_tool).collect()),
            );
            if let Some(tool_choice) = write_tool_choice(request) {
                body.insert("tool_choice".to_owned(), tool_choice);
            }
        }
        if let Some(thinking) = write_thinking(request.reasoning) {
            body.insert("thinking".to_owned(), thinking);
        }
        let effort = effort_sent_of(request.reasoning);
        if let Some(output_config) = write_output_config(effort, request.response_format.as_ref()) {
            body.insert("output_config".to_owned(), output_config);
        }
        if let Some(temperature) = request.temperature {
            body.insert("temperature".to_owned(), json!(temperature));
        }
        if let Some(top_p) = request.top_p {
            body.insert("top_p".to_owned(), json!(top_p));
        }
        if let Some(stop_sequences) = &request.stop_sequences {
            body.insert("stop_sequences".to_owned(), json!(stop_sequences));
        }
        if request.stream.is_some() {
            body.insert("stream".to_owned(), json!(true));
        }
        Ok(UpstreamHttpRequest {
            url: format!("{}{MESSAGES_PATH}", target.base_url.trim_end_matches('/')),
            headers: vec![
                ("content-type".to_owned(), "application/json".to_owned()),
                ("anthropic-version".to_owned(), ANTHROPIC_VERSION.to_owned()),
            ],
            body: to_js_json(&Value::Object(body)),
            sent_parameters: SentParameters {
                max_output_tokens: Some(max_tokens),
                reasoning_effort: effort,
                thinking_budget_tokens: request
                    .reasoning
                    .and_then(|reasoning| reasoning.budget_tokens),
            },
            is_answered_as_stream: false,
        })
    }

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError> {
        parse_messages_response(body)
    }

    fn start_stream(&self) -> Box<dyn UpstreamStreamParser> {
        Box::new(MessagesStreamParser::default())
    }
}

fn write_messages(messages: &[InferenceMessage]) -> Result<Value, UpstreamWriteError> {
    let mut written: Vec<MessageParam> = Vec::new();
    for message in messages {
        let next = write_message(message)?;
        match written.last_mut() {
            Some(previous) if previous.role == next.role => previous.content.extend(next.content),
            _ => written.push(next),
        }
    }
    Ok(Value::Array(
        written
            .into_iter()
            .filter(|message| !message.content.is_empty())
            .map(|message| json!({ "role": message.role, "content": message.content }))
            .collect(),
    ))
}

fn write_message(message: &InferenceMessage) -> Result<MessageParam, UpstreamWriteError> {
    Ok(match message {
        InferenceMessage::User { content } => MessageParam {
            role: "user",
            content: write_user_blocks(content),
        },
        InferenceMessage::Tool {
            tool_call_id,
            content,
        } => MessageParam {
            role: "user",
            content: vec![json!({
                "type": "tool_result",
                "tool_use_id": tool_call_id,
                "content": write_user_blocks(content),
            })],
        },
        InferenceMessage::Assistant { content } => {
            let mut blocks = Vec::new();
            for part in content {
                blocks.extend(write_assistant_block(part)?);
            }
            MessageParam {
                role: "assistant",
                content: blocks,
            }
        }
    })
}

fn write_user_blocks(content: &[UserContentPart]) -> Vec<Value> {
    content
        .iter()
        .flat_map(|part| match part {
            UserContentPart::Text(text) => write_text_blocks(std::slice::from_ref(text)),
            UserContentPart::Image {
                source,
                cache_marker,
            } => vec![write_image_block(source, *cache_marker)],
        })
        .collect()
}

/// `writeTextBlocks`: empty texts are not sent.
fn write_text_blocks(parts: &[TextPart]) -> Vec<Value> {
    parts
        .iter()
        .filter(|part| !part.text.is_empty())
        .map(|part| {
            with_cache_control(
                json!({ "type": "text", "text": part.text }),
                part.cache_marker,
            )
        })
        .collect()
}

fn write_image_block(source: &ImageSource, cache_marker: Option<CacheMarker>) -> Value {
    let source = match source {
        ImageSource::Url { url } => json!({ "type": "url", "url": url }),
        ImageSource::Base64 { media_type, data } => {
            json!({ "type": "base64", "media_type": media_type, "data": data })
        }
    };
    with_cache_control(json!({ "type": "image", "source": source }), cache_marker)
}

/// `writeAssistantBlock`: reasoning goes back only with its signature (ADR 0045).
fn write_assistant_block(part: &AssistantContentPart) -> Result<Vec<Value>, UpstreamWriteError> {
    Ok(match part {
        AssistantContentPart::Text(text) => write_text_blocks(std::slice::from_ref(text)),
        AssistantContentPart::Reasoning {
            signature: None, ..
        } => Vec::new(),
        AssistantContentPart::Reasoning {
            text,
            signature: Some(signature),
        } => vec![json!({ "type": "thinking", "thinking": text, "signature": signature })],
        AssistantContentPart::ToolCall(call) => vec![json!({
            "type": "tool_use",
            "id": call.id,
            "name": call.name,
            "input": tool_input_of(call)?,
        })],
    })
}

/// `toolInputOf`: Anthropic takes a tool call's arguments as a JSON object.
fn tool_input_of(call: &ToolCallPart) -> Result<Value, UpstreamWriteError> {
    match serde_json::from_str::<Value>(&call.arguments) {
        Ok(input @ Value::Object(_)) => Ok(input),
        _ => Err(UpstreamWriteError(format!(
            "The arguments of tool call {} must be a JSON object.",
            call.id
        ))),
    }
}

fn write_tool(tool: &FunctionTool) -> Value {
    let mut definition = Map::new();
    definition.insert("name".to_owned(), json!(tool.name));
    if let Some(description) = &tool.description {
        definition.insert("description".to_owned(), json!(description));
    }
    definition.insert(
        "input_schema".to_owned(),
        Value::Object(tool.parameters.clone()),
    );
    if let Some(strict) = tool.strict {
        definition.insert("strict".to_owned(), json!(strict));
    }
    with_cache_control(Value::Object(definition), tool.cache_marker)
}

/// `writeToolChoice`: parallel tool use off is Anthropic's
/// `disable_parallel_tool_use`, which needs a tool choice to sit on.
fn write_tool_choice(request: &InferenceRequest) -> Option<Value> {
    let is_parallel_disabled = request.parallel_tool_calls == Some(false);
    let choice = match &request.tool_choice {
        Some(choice) => choice,
        None if is_parallel_disabled => &ToolChoice::Auto,
        None => return None,
    };
    let mut written = match choice {
        ToolChoice::Auto => json!({ "type": "auto" }),
        ToolChoice::None => json!({ "type": "none" }),
        ToolChoice::Required => json!({ "type": "any" }),
        ToolChoice::Tool { name } => json!({ "type": "tool", "name": name }),
    };
    if is_parallel_disabled
        && !matches!(choice, ToolChoice::None)
        && let Some(object) = written.as_object_mut()
    {
        object.insert("disable_parallel_tool_use".to_owned(), json!(true));
    }
    Some(written)
}

/// `writeThinking`: a budget as a fixed budget, an effort level as adaptive
/// thinking with a readable summary (ADR 0046).
fn write_thinking(reasoning: Option<Reasoning>) -> Option<Value> {
    let reasoning = reasoning?;
    if let Some(budget_tokens) = reasoning.budget_tokens {
        return Some(json!({ "type": "enabled", "budget_tokens": budget_tokens }));
    }
    match reasoning.effort {
        None | Some(ReasoningEffort::None) => None,
        Some(_) => Some(json!({ "type": "adaptive", "display": "summarized" })),
    }
}

/// `effortSentOf` through `EFFORT_LEVELS`.
fn effort_sent_of(reasoning: Option<Reasoning>) -> Option<ReasoningEffort> {
    let reasoning = reasoning?;
    if reasoning.budget_tokens.is_some() {
        return None;
    }
    match reasoning.effort? {
        ReasoningEffort::None => None,
        ReasoningEffort::Minimal | ReasoningEffort::Low => Some(ReasoningEffort::Low),
        effort @ (ReasoningEffort::Medium | ReasoningEffort::High | ReasoningEffort::Xhigh) => {
            Some(effort)
        }
    }
}

fn write_output_config(
    effort: Option<ReasoningEffort>,
    response_format: Option<&ResponseFormat>,
) -> Option<Value> {
    let mut output_config = Map::new();
    if let Some(effort) = effort {
        output_config.insert("effort".to_owned(), json!(effort.as_str()));
    }
    if let Some(ResponseFormat::JsonSchema { schema, .. }) = response_format {
        output_config.insert(
            "format".to_owned(),
            json!({ "type": "json_schema", "schema": schema }),
        );
    }
    (!output_config.is_empty()).then_some(Value::Object(output_config))
}

fn with_cache_control(mut block: Value, marker: Option<CacheMarker>) -> Value {
    let (Some(marker), Some(object)) = (marker, block.as_object_mut()) else {
        return block;
    };
    let mut cache_control = Map::new();
    cache_control.insert("type".to_owned(), json!("ephemeral"));
    if let Some(ttl) = marker.ttl {
        cache_control.insert("ttl".to_owned(), json!(ttl.as_str()));
    }
    object.insert("cache_control".to_owned(), Value::Object(cache_control));
    block
}
