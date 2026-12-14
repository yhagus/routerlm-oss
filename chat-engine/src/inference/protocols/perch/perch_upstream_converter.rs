use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, ImageSource, InferenceMessage, InferenceRequest, InferenceResponse,
    InferenceStreamEvent, StopReason, TextPart, TokenUsage, UsageReport, UserContentPart,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamStreamParser,
    UpstreamTarget, UpstreamWriteError,
};
use crate::libs::models::js_json::to_js_json;
use crate::usage::models::usage_job::SentParameters;

const MODEL_CALL_PATH: &str = "/api/perch-terminal/model-call";
const LANE: &str = "chat";
const CLIENT_SURFACE: &str = "cli";
const PART_SEPARATOR: &str = "\n\n";
const STREAM_END: &str = "[DONE]";

pub(crate) struct PerchUpstreamConverter;

pub(crate) static PERCH_UPSTREAM_CONVERTER: PerchUpstreamConverter = PerchUpstreamConverter;

fn roost_tier_of(upstream_model_id: &str) -> Option<&'static str> {
    match upstream_model_id {
        "perch" => Some("standard"),
        "perch-standard-max" => Some("standard_max"),
        "perch-pro" => Some("pro"),
        "perch-pro-max" => Some("pro_max"),
        _ => None,
    }
}

fn address_of(upstream_model_id: &str) -> Vec<(&'static str, Value)> {
    match roost_tier_of(upstream_model_id) {
        Some(tier) => vec![("roostModelChoice", json!(tier))],
        None => vec![("manualModelOptionId", json!(upstream_model_id))],
    }
}

impl UpstreamProtocolConverter for PerchUpstreamConverter {
    fn protocol(&self) -> &'static str {
        "perch"
    }

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError> {
        let mut envelope = Map::new();
        envelope.insert("messages".to_owned(), Value::Array(write_messages(request)));
        if !request.tools.is_empty() {
            envelope.insert(
                "tools".to_owned(),
                Value::Array(request.tools.iter().map(write_tool).collect()),
            );
            envelope.insert(
                "toolChoice".to_owned(),
                json!(write_tool_choice(request.tool_choice.as_ref())),
            );
        }
        if let Some(temperature) = request.temperature {
            envelope.insert("temperature".to_owned(), json!(temperature));
        }
        let max_tokens = request.max_output_tokens.or(target.max_output_tokens);
        if let Some(max_tokens) = max_tokens {
            envelope.insert("maxTokens".to_owned(), json!(max_tokens));
        }
        if let Some(stop) = &request.stop_sequences
            && !stop.is_empty()
        {
            envelope.insert("stop".to_owned(), json!(stop));
        }

        let mut body = Map::new();
        body.insert("request".to_owned(), Value::Object(envelope));
        body.insert("lane".to_owned(), json!(LANE));
        body.insert("strictManual".to_owned(), json!(false));
        body.insert("preferredModelId".to_owned(), Value::Null);
        body.insert("avoidModelIds".to_owned(), json!([]));
        body.insert("attribution".to_owned(), Value::Null);
        body.insert("clientSurface".to_owned(), json!(CLIENT_SURFACE));
        for (key, value) in address_of(&target.upstream_model_id) {
            body.insert(key.to_owned(), value);
        }

        Ok(UpstreamHttpRequest {
            url: format!("{}{MODEL_CALL_PATH}", target.base_url.trim_end_matches('/')),
            headers: vec![
                ("content-type".to_owned(), "application/json".to_owned()),
                ("accept".to_owned(), "text/event-stream".to_owned()),
            ],
            body: to_js_json(&Value::Object(body)),
            sent_parameters: SentParameters {
                max_output_tokens: max_tokens,
                ..SentParameters::default()
            },
            is_answered_as_stream: true,
        })
    }

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError> {
        let answer = body
            .get("text")
            .and_then(Value::as_str)
            .or_else(|| body.get("content").and_then(Value::as_str))
            .unwrap_or("");

        let mut content: Vec<AssistantContentPart> = Vec::new();
        if !answer.is_empty() {
            content.push(AssistantContentPart::Text(TextPart::new(answer)));
        }
        if let Some(tool_calls) = body.get("toolCalls").and_then(Value::as_array) {
            for call in tool_calls {
                if let Some(part) = tool_call_part(call) {
                    content.push(part);
                }
            }
        }

        Ok(InferenceResponse {
            content,
            stop_reason: stop_reason_of(body.get("finishReason")),
            usage: token_usage_of(body.get("usage")),
            served_tier_value: None,
            served_model_name: body.get("model").and_then(Value::as_str).map(str::to_owned),
        })
    }

    fn start_stream(&self) -> Box<dyn UpstreamStreamParser> {
        Box::new(PerchStreamParser::default())
    }
}

fn write_messages(request: &InferenceRequest) -> Vec<Value> {
    let system = request
        .system
        .iter()
        .map(|part| part.text.as_str())
        .collect::<Vec<_>>()
        .join(PART_SEPARATOR);
    let mut messages: Vec<Value> = Vec::new();
    if !system.is_empty() {
        messages.push(json!({ "role": "system", "content": system }));
    }
    for message in &request.messages {
        messages.extend(write_message(message));
    }
    messages
}

fn write_message(message: &InferenceMessage) -> Vec<Value> {
    match message {
        InferenceMessage::User { content } => {
            vec![json!({ "role": "user", "content": write_user_content(content) })]
        }
        InferenceMessage::Tool {
            tool_call_id,
            content,
        } => {
            let text = content
                .iter()
                .filter_map(|part| match part {
                    UserContentPart::Text(text) => Some(text.text.as_str()),
                    UserContentPart::Image { .. } => None,
                })
                .collect::<Vec<_>>()
                .join(PART_SEPARATOR);
            vec![json!({ "role": "tool", "tool_call_id": tool_call_id, "content": text })]
        }
        InferenceMessage::Assistant { content } => vec![write_assistant_message(content)],
    }
}

fn write_user_content(content: &[UserContentPart]) -> Value {
    if let [UserContentPart::Text(text)] = content {
        return json!(text.text);
    }
    Value::Array(
        content
            .iter()
            .map(|part| match part {
                UserContentPart::Text(text) => json!({ "type": "text", "text": text.text }),
                UserContentPart::Image { source, .. } => {
                    json!({ "type": "image_url", "image_url": { "url": image_url_of(source) } })
                }
            })
            .collect(),
    )
}

fn image_url_of(source: &ImageSource) -> String {
    match source {
        ImageSource::Url { url } => url.clone(),
        ImageSource::Base64 { media_type, data } => {
            format!("data:{media_type};base64,{data}")
        }
    }
}

fn write_assistant_message(content: &[AssistantContentPart]) -> Value {
    let text = content
        .iter()
        .filter_map(|part| match part {
            AssistantContentPart::Text(text) => Some(text.text.as_str()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("");
    let tool_calls: Vec<&crate::inference::models::internal_format::ToolCallPart> = content
        .iter()
        .filter_map(|part| match part {
            AssistantContentPart::ToolCall(call) => Some(call),
            _ => None,
        })
        .collect();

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
    if !tool_calls.is_empty() {
        message.insert(
            "tool_calls".to_owned(),
            Value::Array(
                tool_calls
                    .iter()
                    .map(|call| {
                        json!({
                            "id": call.id,
                            "type": "function",
                            "function": { "name": call.name, "arguments": call.arguments },
                        })
                    })
                    .collect(),
            ),
        );
    }
    Value::Object(message)
}

fn write_tool(tool: &crate::inference::models::internal_format::FunctionTool) -> Value {
    let mut function = Map::new();
    function.insert("name".to_owned(), json!(tool.name));
    if let Some(description) = &tool.description {
        function.insert("description".to_owned(), json!(description));
    }
    function.insert(
        "parameters".to_owned(),
        Value::Object(tool.parameters.clone()),
    );
    json!({ "type": "function", "function": Value::Object(function) })
}

fn write_tool_choice(
    choice: Option<&crate::inference::models::internal_format::ToolChoice>,
) -> String {
    use crate::inference::models::internal_format::ToolChoice;
    match choice {
        Some(ToolChoice::None) => "none".to_owned(),
        Some(ToolChoice::Required) => "required".to_owned(),
        Some(ToolChoice::Tool { name }) => name.clone(),
        _ => "auto".to_owned(),
    }
}

fn tool_call_part(call: &Value) -> Option<AssistantContentPart> {
    let function = call.get("function");
    let name = function
        .and_then(|f| f.get("name"))
        .and_then(Value::as_str)
        .or_else(|| call.get("name").and_then(Value::as_str))?;
    let raw_arguments = function
        .and_then(|f| f.get("arguments"))
        .or_else(|| call.get("arguments"))
        .cloned()
        .unwrap_or_else(|| json!("{}"));
    let arguments = match raw_arguments {
        Value::String(text) => text,
        other => other.to_string(),
    };
    Some(AssistantContentPart::ToolCall(
        crate::inference::models::internal_format::ToolCallPart {
            id: call
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| format!("call_{name}")),
            name: name.to_owned(),
            arguments,
        },
    ))
}

fn stop_reason_of(finish_reason: Option<&Value>) -> StopReason {
    match finish_reason.and_then(Value::as_str) {
        Some("stop" | "end_turn") => StopReason::End,
        Some("length" | "max_tokens") => StopReason::MaxTokens,
        Some("tool_use" | "tool_calls") => StopReason::ToolCalls,
        Some("stop_sequence") => StopReason::StopSequence,
        Some("content_filter") => StopReason::ContentFilter,
        _ => StopReason::Other,
    }
}

fn token_usage_of(usage: Option<&Value>) -> TokenUsage {
    let Some(usage) = usage.filter(|value| value.is_object()) else {
        return TokenUsage::default();
    };
    let number = |key: &str| usage.get(key).and_then(Value::as_f64);
    let cache_read_tokens = number("cachedInputTokens")
        .or_else(|| number("cacheReadTokens"))
        .unwrap_or(0.0);
    let cache_write_tokens = number("cacheWriteTokens").unwrap_or(0.0);
    TokenUsage {
        input_tokens: number("inputTokens")
            .map(|value| value - cache_read_tokens - cache_write_tokens),
        output_tokens: number("outputTokens"),
        cache_read_tokens: Some(cache_read_tokens),
        cache_write_tokens: Some(cache_write_tokens),
        reasoning_tokens: number("reasoningTokens"),
        credit_cost: number("credit"),
    }
}

#[derive(Default)]
struct PerchStreamParser {
    done: bool,
    streamed_answer: String,
}

impl PerchStreamParser {
    fn parse_frame(
        &mut self,
        data: &str,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let Ok(frame) = serde_json::from_str::<Value>(data) else {
            return Err(UpstreamProtocolError(
                "A Perch stream frame is not JSON".to_owned(),
            ));
        };
        match frame.get("type").and_then(Value::as_str) {
            Some(kind @ ("reasoning_delta" | "answer_delta")) => {
                let text = frame
                    .get("text")
                    .and_then(Value::as_str)
                    .or_else(|| frame.get("delta").and_then(Value::as_str))
                    .unwrap_or("");
                Ok(if text.is_empty() {
                    Vec::new()
                } else if kind == "reasoning_delta" {
                    vec![InferenceStreamEvent::ReasoningDelta {
                        text: text.to_owned(),
                    }]
                } else {
                    self.streamed_answer.push_str(text);
                    vec![InferenceStreamEvent::TextDelta {
                        text: text.to_owned(),
                    }]
                })
            }
            Some("tool_call_delta") => {
                let index = frame.get("index").and_then(Value::as_f64).unwrap_or(0.0);
                let mut events = Vec::new();
                if let Some(name) = frame.get("name").and_then(Value::as_str) {
                    events.push(InferenceStreamEvent::ToolCallStart {
                        index,
                        id: frame
                            .get("id")
                            .and_then(Value::as_str)
                            .map(str::to_owned)
                            .unwrap_or_else(|| format!("call_{index}")),
                        name: name.to_owned(),
                    });
                }
                let arguments = frame
                    .get("arguments")
                    .and_then(Value::as_str)
                    .or_else(|| frame.get("delta").and_then(Value::as_str));
                if let Some(arguments_delta) = arguments {
                    events.push(InferenceStreamEvent::ToolCallDelta {
                        index,
                        arguments_delta: arguments_delta.to_owned(),
                    });
                }
                Ok(events)
            }
            Some("stream_restart") => Err(UpstreamProtocolError(
                "Perch restarted the stream after delivering output".to_owned(),
            )),
            Some("done") => {
                let mut events = Vec::new();
                if let Some(answer) = frame.get("text").and_then(Value::as_str)
                    && !answer.is_empty()
                    && answer != self.streamed_answer
                {
                    events.push(InferenceStreamEvent::TextDelta {
                        text: answer.to_owned(),
                    });
                }
                events.push(InferenceStreamEvent::Finish {
                    stop_reason: stop_reason_of(frame.get("finishReason")),
                });
                events.push(InferenceStreamEvent::Usage(UsageReport {
                    usage: token_usage_of(frame.get("usage")),
                    served_tier_value: None,
                    served_model_name: frame
                        .get("model")
                        .and_then(Value::as_str)
                        .map(str::to_owned),
                }));
                Ok(events)
            }
            _ => Ok(Vec::new()),
        }
    }
}

impl UpstreamStreamParser for PerchStreamParser {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        if event.data == STREAM_END {
            self.done = true;
            return Ok(Vec::new());
        }
        let events = self.parse_frame(&event.data)?;
        if events
            .iter()
            .any(|parsed| matches!(parsed, InferenceStreamEvent::Finish { .. }))
        {
            self.done = true;
        }
        Ok(events)
    }

    fn is_done(&self) -> bool {
        self.done
    }

    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        Ok(if self.done {
            Vec::new()
        } else {
            vec![InferenceStreamEvent::Finish {
                stop_reason: StopReason::Other,
            }]
        })
    }
}
