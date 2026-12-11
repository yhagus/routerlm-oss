use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, FunctionTool, ImageSource, InferenceMessage, InferenceRequest,
    InferenceResponse, InferenceStreamEvent, ReasoningEffort, StopReason, TextPart, TokenUsage,
    ToolCallPart, ToolChoice, UsageReport, UserContentPart,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamStreamParser,
    UpstreamTarget, UpstreamWriteError,
};
use crate::libs::models::js_json::to_js_json;
use crate::usage::models::usage_job::SentParameters;

const CREATE_PATH: &str = "/interactions:createPerUserQuota";
const STREAM_END: &str = "[DONE]";
const SKIP_THOUGHT_SIGNATURE: &str = "skip_thought_signature_validator";
const MAX_OUTPUT_TOKENS_PARAMETER: &str = "max_output_tokens";

pub(crate) struct GoogleInteractionsUpstreamConverter;

pub(crate) static GOOGLE_INTERACTIONS_UPSTREAM_CONVERTER: GoogleInteractionsUpstreamConverter =
    GoogleInteractionsUpstreamConverter;

impl UpstreamProtocolConverter for GoogleInteractionsUpstreamConverter {
    fn protocol(&self) -> &'static str {
        "google-interactions"
    }

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError> {
        let dropped = target
            .quirks
            .dropped_parameters
            .as_deref()
            .unwrap_or_default();
        let mut generation_config = Map::new();
        let thinking_level = thinking_level_of(request.reasoning.and_then(|r| r.effort));
        if let Some(level) = thinking_level {
            generation_config.insert("thinking_level".to_owned(), json!(level.as_str()));
            generation_config.insert("thinking_summaries".to_owned(), json!("auto"));
        }
        let max_output_tokens = request.max_output_tokens.filter(|_| {
            !dropped
                .iter()
                .any(|name| name == MAX_OUTPUT_TOKENS_PARAMETER)
        });
        if let Some(max_output_tokens) = max_output_tokens {
            generation_config.insert("max_output_tokens".to_owned(), json!(max_output_tokens));
        }
        if let Some(tool_choice) = request.tool_choice.as_ref().map(write_tool_choice) {
            generation_config.insert("tool_choice".to_owned(), tool_choice);
        }
        let system_instruction = request
            .system
            .iter()
            .map(|part| part.text.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        let mut body = Map::new();
        body.insert("model".to_owned(), json!(target.upstream_model_id));
        body.insert("store".to_owned(), json!(false));
        body.insert("stream".to_owned(), json!(true));
        body.insert("input".to_owned(), write_steps(&request.messages)?);
        if !system_instruction.is_empty() {
            body.insert("system_instruction".to_owned(), json!(system_instruction));
        }
        if !request.tools.is_empty() {
            body.insert(
                "tools".to_owned(),
                Value::Array(request.tools.iter().map(write_tool).collect()),
            );
        }
        if !generation_config.is_empty() {
            body.insert(
                "generation_config".to_owned(),
                Value::Object(generation_config),
            );
        }
        Ok(UpstreamHttpRequest {
            url: format!("{}{CREATE_PATH}", target.base_url.trim_end_matches('/')),
            headers: vec![
                ("content-type".to_owned(), "application/json".to_owned()),
                ("accept".to_owned(), "text/event-stream".to_owned()),
            ],
            body: to_js_json(&Value::Object(body)),
            sent_parameters: SentParameters {
                max_output_tokens,
                reasoning_effort: thinking_level,
                thinking_budget_tokens: None,
            },
            is_answered_as_stream: request.stream.is_none(),
        })
    }

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError> {
        let interaction = Interaction::deserialize(body)
            .map_err(|error| UpstreamProtocolError(format!("Not an interaction: {error}")))?;
        let content = interaction
            .steps
            .unwrap_or_default()
            .iter()
            .filter_map(assistant_part_of)
            .collect();
        Ok(InferenceResponse {
            content,
            stop_reason: stop_reason_of(&interaction.status),
            usage: usage_of(interaction.usage.as_ref()),
            served_tier_value: None,
            served_model_name: None,
        })
    }

    fn start_stream(&self) -> Box<dyn UpstreamStreamParser> {
        Box::new(InteractionStreamParser::default())
    }
}

fn thinking_level_of(effort: Option<ReasoningEffort>) -> Option<ReasoningEffort> {
    effort.filter(|effort| *effort != ReasoningEffort::None)
}

fn write_tool_choice(choice: &ToolChoice) -> Value {
    match choice {
        ToolChoice::Auto => json!("auto"),
        ToolChoice::None => json!("none"),
        ToolChoice::Required => json!("any"),
        ToolChoice::Tool { name } => {
            json!({ "allowed_tools": { "mode": "any", "tools": [name] } })
        }
    }
}

fn write_tool(tool: &FunctionTool) -> Value {
    let mut definition = Map::new();
    definition.insert("type".to_owned(), json!("function"));
    definition.insert("name".to_owned(), json!(tool.name));
    if let Some(description) = &tool.description {
        definition.insert("description".to_owned(), json!(description));
    }
    definition.insert(
        "parameters".to_owned(),
        Value::Object(tool.parameters.clone()),
    );
    Value::Object(definition)
}

fn write_steps(messages: &[InferenceMessage]) -> Result<Value, UpstreamWriteError> {
    let mut tool_names: HashMap<&str, &str> = HashMap::new();
    let mut steps = Vec::new();
    for message in messages {
        match message {
            InferenceMessage::User { content } => {
                let content = write_user_parts(content)?;
                if !content.is_empty() {
                    steps.push(json!({ "type": "user_input", "content": content }));
                }
            }
            InferenceMessage::Tool {
                tool_call_id,
                content,
            } => {
                let mut step = Map::new();
                step.insert("type".to_owned(), json!("function_result"));
                step.insert("call_id".to_owned(), json!(tool_call_id));
                if let Some(name) = tool_names.get(tool_call_id.as_str()) {
                    step.insert("name".to_owned(), json!(name));
                }
                step.insert("result".to_owned(), write_tool_result(content)?);
                steps.push(Value::Object(step));
            }
            InferenceMessage::Assistant { content } => {
                steps.extend(write_assistant_steps(content, &mut tool_names));
            }
        }
    }
    Ok(Value::Array(steps))
}

fn write_user_parts(parts: &[UserContentPart]) -> Result<Vec<Value>, UpstreamWriteError> {
    parts.iter().map(write_user_part).collect()
}

fn write_user_part(part: &UserContentPart) -> Result<Value, UpstreamWriteError> {
    match part {
        UserContentPart::Text(text) => Ok(json!({ "type": "text", "text": text.text })),
        UserContentPart::Image {
            source: ImageSource::Base64 { media_type, data },
            ..
        } => Ok(json!({ "type": "image", "mime_type": media_type, "data": data })),
        UserContentPart::Image {
            source: ImageSource::Url { .. },
            ..
        } => Err(UpstreamWriteError(
            "The Interactions API takes images as base64 data, never as a URL".to_owned(),
        )),
    }
}

fn write_tool_result(content: &[UserContentPart]) -> Result<Value, UpstreamWriteError> {
    let texts: Option<Vec<&str>> = content
        .iter()
        .map(|part| match part {
            UserContentPart::Text(text) => Some(text.text.as_str()),
            UserContentPart::Image { .. } => None,
        })
        .collect();
    match texts {
        Some(texts) => Ok(json!(texts.join("\n"))),
        None => Ok(Value::Array(write_user_parts(content)?)),
    }
}

fn write_assistant_steps<'a>(
    content: &'a [AssistantContentPart],
    tool_names: &mut HashMap<&'a str, &'a str>,
) -> Vec<Value> {
    let mut steps: Vec<Value> = Vec::new();
    let mut output_texts: Option<Vec<Value>> = None;
    let mut is_signed = false;
    for part in content {
        match part {
            AssistantContentPart::Reasoning { text, signature } => {
                flush_output(&mut steps, &mut output_texts);
                is_signed |= signature.is_some();
                let mut step = Map::new();
                step.insert("type".to_owned(), json!("thought"));
                if let Some(signature) = signature {
                    step.insert("signature".to_owned(), json!(signature));
                }
                if !text.trim().is_empty() {
                    step.insert(
                        "summary".to_owned(),
                        json!([{ "type": "text", "text": text }]),
                    );
                }
                steps.push(Value::Object(step));
            }
            AssistantContentPart::Text(TextPart { text, .. }) => {
                if text.is_empty() {
                    continue;
                }
                output_texts
                    .get_or_insert_with(Vec::new)
                    .push(json!({ "type": "text", "text": text }));
            }
            AssistantContentPart::ToolCall(ToolCallPart {
                id,
                name,
                arguments,
            }) => {
                flush_output(&mut steps, &mut output_texts);
                if !is_signed {
                    steps.push(json!({
                        "type": "thought",
                        "signature": SKIP_THOUGHT_SIGNATURE,
                    }));
                    is_signed = true;
                }
                tool_names.insert(id, name);
                steps.push(json!({
                    "type": "function_call",
                    "id": id,
                    "name": name,
                    "arguments": json_arguments_of(arguments),
                }));
            }
        }
    }
    flush_output(&mut steps, &mut output_texts);
    steps
}

fn flush_output(steps: &mut Vec<Value>, output_texts: &mut Option<Vec<Value>>) {
    if let Some(content) = output_texts.take() {
        steps.push(json!({ "type": "model_output", "content": content }));
    }
}

fn json_arguments_of(arguments_text: &str) -> Value {
    match serde_json::from_str::<Value>(arguments_text) {
        Ok(parsed @ Value::Object(_)) => parsed,
        _ => Value::Object(Map::new()),
    }
}

#[derive(Deserialize)]
struct Interaction {
    status: String,
    steps: Option<Vec<Value>>,
    usage: Option<InteractionUsage>,
}

#[derive(Deserialize)]
struct InteractionUsage {
    total_input_tokens: Option<f64>,
    total_output_tokens: Option<f64>,
    total_cached_tokens: Option<f64>,
    total_thought_tokens: Option<f64>,
}

fn usage_of(usage: Option<&InteractionUsage>) -> TokenUsage {
    let cached = usage.and_then(|usage| usage.total_cached_tokens);
    let input = usage.and_then(|usage| usage.total_input_tokens);
    TokenUsage {
        input_tokens: input.map(|input| input - cached.unwrap_or(0.0)),
        output_tokens: usage.and_then(|usage| usage.total_output_tokens),
        cache_read_tokens: cached,
        cache_write_tokens: None,
        reasoning_tokens: usage.and_then(|usage| usage.total_thought_tokens),
        credit_cost: None,
    }
}

fn stop_reason_of(status: &str) -> StopReason {
    match status {
        "completed" => StopReason::End,
        "requires_action" => StopReason::ToolCalls,
        "incomplete" => StopReason::MaxTokens,
        _ => StopReason::Other,
    }
}

fn str_field<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

fn assistant_part_of(step: &Value) -> Option<AssistantContentPart> {
    match str_field(step, "type")? {
        "thought" => Some(AssistantContentPart::Reasoning {
            text: text_of_content(step.get("summary")),
            signature: str_field(step, "signature").map(str::to_owned),
        }),
        "model_output" => Some(AssistantContentPart::Text(TextPart::new(text_of_content(
            step.get("content"),
        )))),
        "function_call" => {
            let arguments = step
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| Value::Object(Map::new()));
            Some(AssistantContentPart::ToolCall(ToolCallPart {
                id: str_field(step, "id").unwrap_or_default().to_owned(),
                name: str_field(step, "name").unwrap_or_default().to_owned(),
                arguments: to_js_json(&arguments),
            }))
        }
        _ => None,
    }
}

fn text_of_content(content: Option<&Value>) -> String {
    let Some(Value::Array(parts)) = content else {
        return String::new();
    };
    parts
        .iter()
        .filter(|part| str_field(part, "type") == Some("text"))
        .filter_map(|part| str_field(part, "text"))
        .collect()
}

struct StartedToolCall {
    arguments: String,
    complete: Value,
}

#[derive(Default)]
struct InteractionStreamParser {
    is_done: bool,
    tool_calls: HashMap<i64, StartedToolCall>,
    signatures: HashMap<i64, String>,
}

impl UpstreamStreamParser for InteractionStreamParser {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        if event.data == STREAM_END {
            self.is_done = true;
            return Ok(Vec::new());
        }
        let json: Value = serde_json::from_str(&event.data)
            .map_err(|_| UpstreamProtocolError("A stream chunk is not JSON".to_owned()))?;
        let Some(event_type) = str_field(&json, "event_type") else {
            return Err(UpstreamProtocolError(
                "Not an interaction stream event: event_type is missing".to_owned(),
            ));
        };
        let index = json.get("index").and_then(Value::as_i64);
        match event_type {
            "step.start" => Ok(self.start(index, json.get("step"))),
            "step.delta" => Ok(self.delta(index, json.get("delta"))),
            "step.stop" => Ok(self.stop(index)),
            "interaction.completed" => self.completed(json.get("interaction")),
            "error" => Err(UpstreamProtocolError(
                json.get("error")
                    .and_then(|error| str_field(error, "message"))
                    .unwrap_or("The upstream reported an error mid-stream")
                    .to_owned(),
            )),
            _ => Ok(Vec::new()),
        }
    }

    fn is_done(&self) -> bool {
        self.is_done
    }

    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        Ok(Vec::new())
    }
}

impl InteractionStreamParser {
    fn start(&mut self, index: Option<i64>, step: Option<&Value>) -> Vec<InferenceStreamEvent> {
        let (Some(index), Some(step)) = (index, step) else {
            return Vec::new();
        };
        match str_field(step, "type") {
            Some("thought") => {
                if let Some(signature) = str_field(step, "signature") {
                    self.signatures.insert(index, signature.to_owned());
                }
                Vec::new()
            }
            Some("function_call") => {
                self.tool_calls.insert(
                    index,
                    StartedToolCall {
                        arguments: String::new(),
                        complete: step
                            .get("arguments")
                            .cloned()
                            .unwrap_or_else(|| Value::Object(Map::new())),
                    },
                );
                vec![InferenceStreamEvent::ToolCallStart {
                    index: index_number(index),
                    id: str_field(step, "id").unwrap_or_default().to_owned(),
                    name: str_field(step, "name").unwrap_or_default().to_owned(),
                }]
            }
            _ => Vec::new(),
        }
    }

    fn delta(&mut self, index: Option<i64>, delta: Option<&Value>) -> Vec<InferenceStreamEvent> {
        let (Some(index), Some(delta)) = (index, delta) else {
            return Vec::new();
        };
        match str_field(delta, "type") {
            Some("text") => non_empty(str_field(delta, "text"))
                .map(|text| InferenceStreamEvent::TextDelta {
                    text: text.to_owned(),
                })
                .into_iter()
                .collect(),
            Some("thought_summary") => {
                let text = delta
                    .get("content")
                    .and_then(|content| str_field(content, "text"));
                non_empty(text)
                    .map(|text| InferenceStreamEvent::ReasoningDelta {
                        text: text.to_owned(),
                    })
                    .into_iter()
                    .collect()
            }
            Some("thought_signature") => {
                if let Some(signature) = non_empty(str_field(delta, "signature")) {
                    self.signatures
                        .entry(index)
                        .or_default()
                        .push_str(signature);
                }
                Vec::new()
            }
            Some("arguments_delta") => {
                let (Some(call), Some(arguments)) = (
                    self.tool_calls.get_mut(&index),
                    non_empty(str_field(delta, "arguments")),
                ) else {
                    return Vec::new();
                };
                call.arguments.push_str(arguments);
                vec![InferenceStreamEvent::ToolCallDelta {
                    index: index_number(index),
                    arguments_delta: arguments.to_owned(),
                }]
            }
            _ => Vec::new(),
        }
    }

    fn stop(&mut self, index: Option<i64>) -> Vec<InferenceStreamEvent> {
        let Some(index) = index else {
            return Vec::new();
        };
        let mut events = Vec::new();
        if let Some(signature) = self.signatures.remove(&index) {
            events.push(InferenceStreamEvent::ReasoningSignature { signature });
        }
        if let Some(call) = self.tool_calls.remove(&index)
            && call.arguments.is_empty()
        {
            events.push(InferenceStreamEvent::ToolCallDelta {
                index: index_number(index),
                arguments_delta: to_js_json(&call.complete),
            });
        }
        events
    }

    fn completed(
        &mut self,
        interaction: Option<&Value>,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        self.is_done = true;
        let Some(interaction) = interaction.filter(|value| !value.is_null()) else {
            return Err(UpstreamProtocolError(
                "The interaction completed without a result".to_owned(),
            ));
        };
        let interaction = Interaction::deserialize(interaction)
            .map_err(|error| UpstreamProtocolError(format!("Not an interaction: {error}")))?;
        Ok(vec![
            InferenceStreamEvent::Usage(UsageReport {
                usage: usage_of(interaction.usage.as_ref()),
                served_tier_value: None,
                served_model_name: None,
            }),
            InferenceStreamEvent::Finish {
                stop_reason: stop_reason_of(&interaction.status),
            },
        ])
    }
}

fn non_empty(text: Option<&str>) -> Option<&str> {
    text.filter(|text| !text.is_empty())
}

#[expect(clippy::cast_precision_loss, reason = "a small step index")]
fn index_number(index: i64) -> f64 {
    index as f64
}
