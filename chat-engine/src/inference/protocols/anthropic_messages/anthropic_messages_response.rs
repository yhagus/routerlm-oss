//! Reads an Anthropic Messages answer, whole or streamed, the counterpart of
//! `src/inference/protocols/anthropic-messages/anthropic-messages-response.ts`.

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::inference::models::internal_format::{
    AssistantContentPart, InferenceResponse, InferenceStreamEvent, StopReason, TextPart,
    TokenUsage, ToolCallPart, UsageReport,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamProtocolError, UpstreamStreamParser, parse_event_json,
};
use crate::libs::models::js_json::to_js_json;

/// The stream event types the parser reads; any other type is skipped.
const KNOWN_STREAM_EVENT_TYPES: [&str; 8] = [
    "message_start",
    "content_block_start",
    "content_block_delta",
    "content_block_stop",
    "message_delta",
    "message_stop",
    "ping",
    "error",
];

/// `usageSchema`.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
struct MessagesUsage {
    input_tokens: Option<f64>,
    output_tokens: Option<f64>,
    cache_creation_input_tokens: Option<f64>,
    cache_read_input_tokens: Option<f64>,
}

/// `stopReasonOf`.
fn stop_reason_of(stop_reason: Option<&str>) -> StopReason {
    match stop_reason {
        None | Some("") => StopReason::End,
        Some("end_turn" | "pause_turn") => StopReason::End,
        Some("max_tokens" | "model_context_window_exceeded") => StopReason::MaxTokens,
        Some("stop_sequence") => StopReason::StopSequence,
        Some("tool_use") => StopReason::ToolCalls,
        Some("refusal") => StopReason::ContentFilter,
        Some(_) => StopReason::Other,
    }
}

/// `tokenUsageOf`: cache counts are 0, not unknown, once input is known.
fn token_usage_of(usage: &MessagesUsage) -> TokenUsage {
    let zero_when_input_known = usage.input_tokens.map(|_| 0.0);
    TokenUsage {
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        cache_read_tokens: usage.cache_read_input_tokens.or(zero_when_input_known),
        cache_write_tokens: usage.cache_creation_input_tokens.or(zero_when_input_known),
        reasoning_tokens: None,
        credit_cost: None,
    }
}

/// `messageSchema`.
#[derive(Deserialize)]
struct Message {
    content: Vec<Map<String, Value>>,
    stop_reason: Option<String>,
    usage: MessagesUsage,
    model: Option<String>,
}

/// `contentBlockSchema`: the blocks that are read; others are skipped.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum ContentBlock {
    Text {
        text: String,
    },
    Thinking {
        thinking: String,
        signature: String,
    },
    ToolUse {
        id: String,
        name: String,
        input: Value,
    },
}

/// `parseMessagesResponse`.
pub(crate) fn parse_messages_response(
    body: Value,
) -> Result<InferenceResponse, UpstreamProtocolError> {
    let message = Message::deserialize(body)
        .map_err(|error| UpstreamProtocolError(format!("Not a message: {error}")))?;
    if message
        .content
        .iter()
        .any(|block| !block.get("type").is_some_and(Value::is_string))
    {
        return Err(UpstreamProtocolError(
            "Not a message: a content block has no string type".to_owned(),
        ));
    }
    let content = message
        .content
        .into_iter()
        .filter_map(|block| ContentBlock::deserialize(Value::Object(block)).ok())
        .map(|block| match block {
            ContentBlock::Text { text } => AssistantContentPart::Text(TextPart::new(text)),
            ContentBlock::Thinking {
                thinking,
                signature,
            } => AssistantContentPart::Reasoning {
                text: thinking,
                signature: Some(signature),
            },
            ContentBlock::ToolUse { id, name, input } => {
                AssistantContentPart::ToolCall(ToolCallPart {
                    id,
                    name,
                    arguments: to_js_json(&input),
                })
            }
        })
        .collect();
    Ok(InferenceResponse {
        content,
        stop_reason: stop_reason_of(message.stop_reason.as_deref()),
        usage: token_usage_of(&message.usage),
        served_tier_value: None,
        served_model_name: message.model.filter(|model| !model.is_empty()),
    })
}

/// `streamEventSchema`.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum StreamEvent {
    MessageStart {
        message: StartedMessage,
    },
    ContentBlockStart {
        index: f64,
        content_block: Value,
    },
    ContentBlockDelta {
        index: f64,
        delta: Value,
    },
    ContentBlockStop,
    MessageDelta {
        delta: MessageDeltaBody,
        usage: Option<MessagesUsage>,
    },
    MessageStop,
    Ping,
    Error {
        error: Value,
    },
}

#[derive(Deserialize)]
struct StartedMessage {
    usage: MessagesUsage,
    model: Option<String>,
}

#[derive(Deserialize)]
struct MessageDeltaBody {
    stop_reason: Option<String>,
}

/// `readDeltaSchema`: the deltas that are read; any other delta with a
/// string type is ignored.
#[derive(Deserialize)]
#[serde(tag = "type")]
enum ReadDelta {
    #[serde(rename = "text_delta")]
    Text { text: String },
    #[serde(rename = "thinking_delta")]
    Thinking { thinking: String },
    #[serde(rename = "signature_delta")]
    Signature { signature: String },
    #[serde(rename = "input_json_delta")]
    InputJson { partial_json: String },
}

/// `toolUseStartSchema`, for a block of type `tool_use`.
#[derive(Deserialize)]
struct ToolUseStart {
    id: String,
    name: String,
}

/// `StreamState`.
#[derive(Default)]
struct StreamState {
    usage: MessagesUsage,
    served_model_name: Option<String>,
    /// Content block index to tool call index, in start order.
    tool_call_index_by_block: Vec<(f64, f64)>,
}

impl StreamState {
    fn start_tool_call(&mut self, block_index: f64) -> f64 {
        let started = self.tool_call_index_by_block.len();
        // A stream never starts 2^53 tool calls.
        #[expect(clippy::cast_precision_loss, reason = "a small count")]
        let tool_call_index = started as f64;
        self.tool_call_index_by_block
            .retain(|(block, _)| *block != block_index);
        self.tool_call_index_by_block
            .push((block_index, tool_call_index));
        tool_call_index
    }

    fn tool_call_index_of(&self, block_index: f64) -> Option<f64> {
        self.tool_call_index_by_block
            .iter()
            .find(|(block, _)| *block == block_index)
            .map(|(_, tool_call)| *tool_call)
    }

    fn update_usage(&mut self, update: &MessagesUsage) {
        self.usage = MessagesUsage {
            input_tokens: update.input_tokens.or(self.usage.input_tokens),
            output_tokens: update.output_tokens.or(self.usage.output_tokens),
            cache_creation_input_tokens: update
                .cache_creation_input_tokens
                .or(self.usage.cache_creation_input_tokens),
            cache_read_input_tokens: update
                .cache_read_input_tokens
                .or(self.usage.cache_read_input_tokens),
        };
    }
}

/// `MessagesStreamParser`: named events until `message_stop`.
#[derive(Default)]
pub(crate) struct MessagesStreamParser {
    is_done: bool,
    state: StreamState,
}

impl UpstreamStreamParser for MessagesStreamParser {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let json = parse_event_json(&event.data, "A stream event is not JSON")?;
        let Some(event) = parse_stream_event(json)? else {
            return Ok(Vec::new());
        };
        match event {
            StreamEvent::MessageStop => {
                self.is_done = true;
                Ok(vec![InferenceStreamEvent::Usage(UsageReport {
                    usage: token_usage_of(&self.state.usage),
                    served_tier_value: None,
                    served_model_name: self
                        .state
                        .served_model_name
                        .clone()
                        .filter(|name| !name.is_empty()),
                })])
            }
            StreamEvent::ContentBlockDelta { index, delta } => {
                events_of_delta(index, delta, &self.state)
            }
            other => events_of(other, &mut self.state),
        }
    }

    fn is_done(&self) -> bool {
        self.is_done
    }

    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        Err(UpstreamProtocolError(
            "The stream ended before message_stop".to_owned(),
        ))
    }
}

/// `parseStreamEvent`: `None` for an event type the parser does not read.
fn parse_stream_event(json: Value) -> Result<Option<StreamEvent>, UpstreamProtocolError> {
    let event_type = json.get("type").and_then(Value::as_str);
    if event_type.is_some_and(|event_type| !KNOWN_STREAM_EVENT_TYPES.contains(&event_type)) {
        return Ok(None);
    }
    StreamEvent::deserialize(json)
        .map(Some)
        .map_err(|error| UpstreamProtocolError(format!("Not a messages stream event: {error}")))
}

fn has_string_type(value: &Value) -> bool {
    value
        .as_object()
        .is_some_and(|object| object.get("type").is_some_and(Value::is_string))
}

fn events_of(
    event: StreamEvent,
    state: &mut StreamState,
) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
    match event {
        StreamEvent::MessageStart { message } => {
            state.update_usage(&message.usage);
            state.served_model_name = message.model;
            Ok(Vec::new())
        }
        StreamEvent::ContentBlockStart {
            index,
            content_block,
        } => {
            if !has_string_type(&content_block) {
                return Err(UpstreamProtocolError(
                    "Not a messages stream event: its content block has no string type".to_owned(),
                ));
            }
            let is_tool_use = content_block.get("type").and_then(Value::as_str) == Some("tool_use");
            let Some(tool_use) = is_tool_use
                .then(|| ToolUseStart::deserialize(content_block).ok())
                .flatten()
            else {
                return Ok(Vec::new());
            };
            let tool_call_index = state.start_tool_call(index);
            Ok(vec![InferenceStreamEvent::ToolCallStart {
                index: tool_call_index,
                id: tool_use.id,
                name: tool_use.name,
            }])
        }
        StreamEvent::MessageDelta { delta, usage } => {
            state.update_usage(&usage.unwrap_or_default());
            Ok(delta
                .stop_reason
                .filter(|stop_reason| !stop_reason.is_empty())
                .map(|stop_reason| InferenceStreamEvent::Finish {
                    stop_reason: stop_reason_of(Some(&stop_reason)),
                })
                .into_iter()
                .collect())
        }
        StreamEvent::Error { error } => Err(UpstreamProtocolError(format!(
            "The upstream reported an error mid-stream: {}",
            to_js_json(&error)
        ))),
        StreamEvent::ContentBlockDelta { .. }
        | StreamEvent::ContentBlockStop
        | StreamEvent::MessageStop
        | StreamEvent::Ping => Ok(Vec::new()),
    }
}

fn events_of_delta(
    block_index: f64,
    delta: Value,
    state: &StreamState,
) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
    if !has_string_type(&delta) {
        return Err(UpstreamProtocolError(
            "Not a messages stream event: its delta has no string type".to_owned(),
        ));
    }
    let Ok(delta) = ReadDelta::deserialize(delta) else {
        return Ok(Vec::new());
    };
    let event = match delta {
        ReadDelta::Text { text } => InferenceStreamEvent::TextDelta { text },
        ReadDelta::Thinking { thinking } => InferenceStreamEvent::ReasoningDelta { text: thinking },
        ReadDelta::Signature { signature } => {
            InferenceStreamEvent::ReasoningSignature { signature }
        }
        ReadDelta::InputJson { partial_json } => {
            let Some(index) = state.tool_call_index_of(block_index) else {
                return Ok(Vec::new());
            };
            if partial_json.is_empty() {
                return Ok(Vec::new());
            }
            InferenceStreamEvent::ToolCallDelta {
                index,
                arguments_delta: partial_json,
            }
        }
    };
    Ok(vec![event])
}
