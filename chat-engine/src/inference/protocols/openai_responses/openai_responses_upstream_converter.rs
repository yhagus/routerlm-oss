//! OpenAI Responses toward an upstream, the counterpart of
//! `src/inference/protocols/openai-responses/openai-responses-upstream-converter.ts`.
//! Keys are written in Nest's order, so the body is byte-identical to Nest's
//! (ADR 0043); `strict` on every function tool and `store: false` are on
//! purpose (ADR 0046).

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, FunctionTool, ImageSource, InferenceMessage, InferenceRequest,
    InferenceResponse, InferenceStreamEvent, ResponseFormat, StopReason, TextPart, TokenUsage,
    ToolCallPart, ToolChoice, UsageReport, UserContentPart,
};
use crate::inference::protocols::server_sent_events::ServerSentEvent;
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamStreamParser,
    UpstreamTarget, UpstreamWriteError, parse_event_json,
};
use crate::libs::models::js_json::to_js_json;
use crate::usage::models::usage_job::SentParameters;

const RESPONSES_PATH: &str = "/responses";
const ENCRYPTED_REASONING: &str = "reasoning.encrypted_content";
/// Chat Completions and Anthropic tools are not strict unless marked.
const DEFAULT_TOOL_STRICTNESS: bool = false;
const PART_SEPARATOR: &str = "\n\n";
const DROPPED_MAX_OUTPUT_TOKENS: &str = "max_output_tokens";
const DROPPED_TEMPERATURE: &str = "temperature";
const DROPPED_TOP_P: &str = "top_p";

pub(crate) struct OpenAiResponsesUpstreamConverter;

pub(crate) static OPENAI_RESPONSES_UPSTREAM_CONVERTER: OpenAiResponsesUpstreamConverter =
    OpenAiResponsesUpstreamConverter;

impl UpstreamProtocolConverter for OpenAiResponsesUpstreamConverter {
    fn protocol(&self) -> &'static str {
        "openai-responses"
    }

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> Result<UpstreamHttpRequest, UpstreamWriteError> {
        let quirks = &target.quirks;
        let dropped = quirks.dropped_parameters.as_deref().unwrap_or_default();
        let is_dropped = |name: &str| dropped.iter().any(|parameter| parameter == name);
        let is_system_input =
            quirks.system_as_developer_message == Some(true) && !request.system.is_empty();
        let mut body = Map::new();
        body.insert("model".to_owned(), json!(target.upstream_model_id));
        if !request.system.is_empty() && !is_system_input {
            let instructions: Vec<&str> = request
                .system
                .iter()
                .map(|part| part.text.as_str())
                .collect();
            body.insert(
                "instructions".to_owned(),
                json!(instructions.join(PART_SEPARATOR)),
            );
        }
        let mut input = Vec::new();
        if is_system_input {
            input.push(write_developer_message(&request.system));
        }
        input.extend(request.messages.iter().flat_map(write_input_items));
        body.insert("input".to_owned(), Value::Array(input));
        if !request.tools.is_empty() {
            body.insert(
                "tools".to_owned(),
                Value::Array(request.tools.iter().map(write_tool).collect()),
            );
        }
        if let Some(tool_choice) = &request.tool_choice {
            body.insert("tool_choice".to_owned(), write_tool_choice(tool_choice));
        }
        if let Some(parallel_tool_calls) = request.parallel_tool_calls {
            body.insert("parallel_tool_calls".to_owned(), json!(parallel_tool_calls));
        }
        if let Some(response_format) = &request.response_format {
            body.insert(
                "text".to_owned(),
                json!({ "format": write_response_format(response_format) }),
            );
        }
        let effort = request.reasoning.and_then(|reasoning| reasoning.effort);
        if let Some(effort) = effort {
            body.insert("reasoning".to_owned(), json!({ "effort": effort.as_str() }));
        }
        let sent_max_output_tokens = request
            .max_output_tokens
            .filter(|_| !is_dropped(DROPPED_MAX_OUTPUT_TOKENS));
        if let Some(max_output_tokens) = sent_max_output_tokens {
            body.insert("max_output_tokens".to_owned(), json!(max_output_tokens));
        }
        if let Some(temperature) = request.temperature
            && !is_dropped(DROPPED_TEMPERATURE)
        {
            body.insert("temperature".to_owned(), json!(temperature));
        }
        if let Some(top_p) = request.top_p
            && !is_dropped(DROPPED_TOP_P)
        {
            body.insert("top_p".to_owned(), json!(top_p));
        }
        if quirks.includes_encrypted_reasoning == Some(true) {
            body.insert("include".to_owned(), json!([ENCRYPTED_REASONING]));
        }
        if quirks.accepts_prompt_cache_key == Some(true)
            && let Some(prompt_cache_key) = &target.prompt_cache_key
        {
            body.insert("prompt_cache_key".to_owned(), json!(prompt_cache_key));
        } else if quirks.forwards_client_prompt_cache_key == Some(true)
            && let Some(prompt_cache_key) = &request.prompt_cache_key
        {
            body.insert("prompt_cache_key".to_owned(), json!(prompt_cache_key));
        }
        if let Some(service_tier_value) = &target.service_tier_value {
            body.insert("service_tier".to_owned(), json!(service_tier_value));
        }
        body.insert("store".to_owned(), json!(false));
        let is_answered_as_stream = request.stream.is_none() && quirks.always_streams == Some(true);
        if request.stream.is_some() || is_answered_as_stream {
            body.insert("stream".to_owned(), json!(true));
        }
        Ok(UpstreamHttpRequest {
            url: format!("{}{RESPONSES_PATH}", target.base_url.trim_end_matches('/')),
            headers: vec![("content-type".to_owned(), "application/json".to_owned())],
            body: to_js_json(&Value::Object(body)),
            sent_parameters: SentParameters {
                max_output_tokens: sent_max_output_tokens,
                reasoning_effort: effort,
                thinking_budget_tokens: None,
            },
            is_answered_as_stream,
        })
    }

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError> {
        let response = ResponseBody::deserialize(body)
            .map_err(|error| UpstreamProtocolError(format!("Not a response: {error}")))?;
        let output = readable_items_of(response.output);
        let has_tool_calls = output
            .iter()
            .any(|item| matches!(item, OutputItem::FunctionCall { .. }));
        Ok(InferenceResponse {
            stop_reason: stop_reason_of(
                response.status.as_deref(),
                response.incomplete_details.as_ref(),
                has_tool_calls,
            ),
            content: output.into_iter().flat_map(content_of_item).collect(),
            usage: token_usage_of(response.usage.as_ref()),
            served_tier_value: response.service_tier.filter(|tier| !tier.is_empty()),
            served_model_name: response.model.filter(|model| !model.is_empty()),
        })
    }

    fn start_stream(&self) -> Box<dyn UpstreamStreamParser> {
        Box::new(ResponsesStreamParser::default())
    }
}

fn write_developer_message(system: &[TextPart]) -> Value {
    let content: Vec<Value> = system
        .iter()
        .map(|part| json!({ "type": "input_text", "text": part.text }))
        .collect();
    json!({ "type": "message", "role": "developer", "content": content })
}

fn write_input_items(message: &InferenceMessage) -> Vec<Value> {
    match message {
        InferenceMessage::User { content } => {
            let content: Vec<Value> = content.iter().map(write_user_part).collect();
            vec![json!({ "type": "message", "role": "user", "content": content })]
        }
        InferenceMessage::Tool {
            tool_call_id,
            content,
        } => vec![json!({
            "type": "function_call_output",
            "call_id": tool_call_id,
            "output": write_tool_output(content),
        })],
        InferenceMessage::Assistant { content } => write_assistant_items(content),
    }
}

fn write_user_part(part: &UserContentPart) -> Value {
    match part {
        UserContentPart::Text(text) => json!({ "type": "input_text", "text": text.text }),
        UserContentPart::Image { source, .. } => {
            let image_url = match source {
                ImageSource::Url { url } => url.clone(),
                ImageSource::Base64 { media_type, data } => {
                    format!("data:{media_type};base64,{data}")
                }
            };
            json!({ "type": "input_image", "image_url": image_url })
        }
    }
}

fn write_tool_output(content: &[UserContentPart]) -> Value {
    if let [UserContentPart::Text(only)] = content {
        return json!(only.text);
    }
    Value::Array(content.iter().map(write_user_part).collect())
}

/// `writeAssistantItems`: consecutive texts share one message item.
fn write_assistant_items(content: &[AssistantContentPart]) -> Vec<Value> {
    let mut items: Vec<Value> = Vec::new();
    let mut open_text: Option<(usize, Vec<Value>)> = None;
    let close = |items: &mut Vec<Value>, open_text: &mut Option<(usize, Vec<Value>)>| {
        if let Some((position, texts)) = open_text.take() {
            items[position] = json!({ "type": "message", "role": "assistant", "content": texts });
        }
    };
    for part in content {
        if let AssistantContentPart::Text(text) = part {
            let (_, texts) = open_text.get_or_insert_with(|| {
                items.push(Value::Null);
                (items.len() - 1, Vec::new())
            });
            texts.push(json!({ "type": "output_text", "text": text.text }));
            continue;
        }
        close(&mut items, &mut open_text);
        match part {
            AssistantContentPart::ToolCall(call) => items.push(json!({
                "type": "function_call",
                "call_id": call.id,
                "name": call.name,
                "arguments": call.arguments,
            })),
            AssistantContentPart::Reasoning {
                text,
                signature: Some(signature),
            } => {
                let summary = if text.is_empty() {
                    json!([])
                } else {
                    json!([{ "type": "summary_text", "text": text }])
                };
                items.push(json!({
                    "type": "reasoning",
                    "summary": summary,
                    "encrypted_content": signature,
                }));
            }
            AssistantContentPart::Reasoning {
                signature: None, ..
            }
            | AssistantContentPart::Text(_) => {}
        }
    }
    close(&mut items, &mut open_text);
    items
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
    definition.insert(
        "strict".to_owned(),
        json!(tool.strict.unwrap_or(DEFAULT_TOOL_STRICTNESS)),
    );
    Value::Object(definition)
}

fn write_tool_choice(choice: &ToolChoice) -> Value {
    match choice {
        ToolChoice::Auto => json!("auto"),
        ToolChoice::None => json!("none"),
        ToolChoice::Required => json!("required"),
        ToolChoice::Tool { name } => json!({ "type": "function", "name": name }),
    }
}

fn write_response_format(format: &ResponseFormat) -> Value {
    match format {
        ResponseFormat::Text => json!({ "type": "text" }),
        ResponseFormat::JsonObject => json!({ "type": "json_object" }),
        ResponseFormat::JsonSchema {
            name,
            schema,
            strict,
        } => {
            let mut written = Map::new();
            written.insert("type".to_owned(), json!("json_schema"));
            written.insert("name".to_owned(), json!(name));
            written.insert("schema".to_owned(), Value::Object(schema.clone()));
            if let Some(strict) = strict {
                written.insert("strict".to_owned(), json!(strict));
            }
            Value::Object(written)
        }
    }
}

/// `responseSchema`.
#[derive(Deserialize)]
struct ResponseBody {
    status: Option<String>,
    incomplete_details: Option<IncompleteDetails>,
    output: Vec<Value>,
    usage: Option<ResponsesUsage>,
    service_tier: Option<String>,
    model: Option<String>,
}

#[derive(Deserialize)]
struct IncompleteDetails {
    reason: Option<String>,
}

/// `usageSchema`.
#[derive(Deserialize)]
struct ResponsesUsage {
    input_tokens: Option<f64>,
    input_tokens_details: Option<InputTokensDetails>,
    output_tokens: Option<f64>,
    output_tokens_details: Option<OutputTokensDetails>,
}

#[derive(Deserialize)]
struct InputTokensDetails {
    cached_tokens: Option<f64>,
}

#[derive(Deserialize)]
struct OutputTokensDetails {
    reasoning_tokens: Option<f64>,
}

/// `outputItemSchema`.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum OutputItem {
    Message {
        content: Vec<MessagePart>,
    },
    Reasoning {
        summary: Option<Vec<ReasoningText>>,
        content: Option<Vec<ReasoningText>>,
        encrypted_content: Option<String>,
    },
    FunctionCall {
        call_id: String,
        name: String,
        arguments: String,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum MessagePart {
    OutputText { text: String },
    Refusal { refusal: String },
}

#[derive(Deserialize)]
struct ReasoningText {
    text: String,
}

/// `lenientOutputSchema`: the items that are read; others are skipped.
fn readable_items_of(output: Vec<Value>) -> Vec<OutputItem> {
    output
        .into_iter()
        .filter_map(|item| OutputItem::deserialize(item).ok())
        .collect()
}

fn content_of_item(item: OutputItem) -> Vec<AssistantContentPart> {
    match item {
        OutputItem::Message { content } => content
            .into_iter()
            .map(|part| {
                let text = match part {
                    MessagePart::OutputText { text } => text,
                    MessagePart::Refusal { refusal } => refusal,
                };
                AssistantContentPart::Text(TextPart::new(text))
            })
            .collect(),
        OutputItem::Reasoning {
            summary,
            content,
            encrypted_content,
        } => {
            let texts = content
                .filter(|texts| !texts.is_empty())
                .or(summary)
                .unwrap_or_default();
            let text: Vec<String> = texts.into_iter().map(|text| text.text).collect();
            vec![AssistantContentPart::Reasoning {
                text: text.join(PART_SEPARATOR),
                signature: encrypted_content.filter(|signature| !signature.is_empty()),
            }]
        }
        OutputItem::FunctionCall {
            call_id,
            name,
            arguments,
        } => vec![AssistantContentPart::ToolCall(ToolCallPart {
            id: call_id,
            name,
            arguments,
        })],
    }
}

/// `stopReasonOf`.
fn stop_reason_of(
    status: Option<&str>,
    incomplete_details: Option<&IncompleteDetails>,
    has_tool_calls: bool,
) -> StopReason {
    let incomplete_reason = incomplete_details
        .and_then(|details| details.reason.as_deref())
        .filter(|reason| !reason.is_empty());
    if status == Some("incomplete")
        && let Some(reason) = incomplete_reason
    {
        return match reason {
            "max_output_tokens" => StopReason::MaxTokens,
            "content_filter" => StopReason::ContentFilter,
            _ => StopReason::Other,
        };
    }
    if has_tool_calls {
        StopReason::ToolCalls
    } else {
        StopReason::End
    }
}

/// `tokenUsageOf`: input tokens exclude cached ones.
fn token_usage_of(usage: Option<&ResponsesUsage>) -> TokenUsage {
    let input_tokens = usage.and_then(|usage| usage.input_tokens);
    let cache_read_tokens = usage
        .and_then(|usage| usage.input_tokens_details.as_ref())
        .and_then(|details| details.cached_tokens)
        .or(input_tokens.map(|_| 0.0));
    TokenUsage {
        input_tokens: input_tokens
            .map(|input_tokens| input_tokens - cache_read_tokens.unwrap_or(0.0)),
        output_tokens: usage.and_then(|usage| usage.output_tokens),
        cache_read_tokens,
        cache_write_tokens: usage.map(|_| 0.0),
        reasoning_tokens: usage
            .and_then(|usage| usage.output_tokens_details.as_ref())
            .and_then(|details| details.reasoning_tokens),
        credit_cost: None,
    }
}

/// The stream event types the parser reads; any other type is skipped.
const READ_EVENT_TYPES: [&str; 12] = [
    "response.output_text.delta",
    "response.refusal.delta",
    "response.reasoning_text.delta",
    "response.reasoning_summary_text.delta",
    "response.reasoning_summary_part.added",
    "response.output_item.added",
    "response.function_call_arguments.delta",
    "response.output_item.done",
    "response.completed",
    "response.incomplete",
    "response.failed",
    "error",
];

/// `streamEventSchema`.
#[derive(Deserialize)]
#[serde(tag = "type")]
enum StreamEvent {
    #[serde(rename = "response.output_text.delta")]
    OutputTextDelta { delta: String },
    #[serde(rename = "response.refusal.delta")]
    RefusalDelta { delta: String },
    #[serde(rename = "response.reasoning_text.delta")]
    ReasoningTextDelta { delta: String },
    #[serde(rename = "response.reasoning_summary_text.delta")]
    ReasoningSummaryTextDelta { delta: String },
    #[serde(rename = "response.reasoning_summary_part.added")]
    ReasoningSummaryPartAdded { summary_index: f64 },
    #[serde(rename = "response.output_item.added")]
    OutputItemAdded { output_index: f64, item: Value },
    #[serde(rename = "response.function_call_arguments.delta")]
    FunctionCallArgumentsDelta { output_index: f64, delta: String },
    #[serde(rename = "response.output_item.done")]
    OutputItemDone { output_index: f64, item: Value },
    #[serde(rename = "response.completed", alias = "response.incomplete")]
    Finished { response: ResponseBody },
    #[serde(rename = "response.failed", alias = "error")]
    Failed,
}

/// `functionCallItemSchema`, for an item of type `function_call`.
#[derive(Deserialize)]
struct FunctionCallItem {
    call_id: String,
    name: String,
    arguments: Option<String>,
}

/// `reasoningItemSchema`, for an item of type `reasoning`.
#[derive(Deserialize)]
struct ReasoningItem {
    encrypted_content: Option<String>,
}

/// `ResponsesStreamParser` with its `ResponseStreamReader`: the stream ends
/// with the body, never on an event.
#[derive(Default)]
struct ResponsesStreamParser {
    /// Output index to tool call index, in start order.
    tool_indexes: Vec<(f64, f64)>,
    tools_with_deltas: Vec<f64>,
}

impl UpstreamStreamParser for ResponsesStreamParser {
    fn parse(
        &mut self,
        event: &ServerSentEvent,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let json = parse_event_json(&event.data, "A stream event is not JSON")?;
        let Some(event_type) = json.get("type").and_then(Value::as_str) else {
            return Err(UpstreamProtocolError(
                "Not a response stream event: it has no string type".to_owned(),
            ));
        };
        if !READ_EVENT_TYPES.contains(&event_type) {
            return Ok(Vec::new());
        }
        let json_text = to_js_json(&json);
        let event = StreamEvent::deserialize(json).map_err(|error| {
            UpstreamProtocolError(format!("Not a response stream event: {error}"))
        })?;
        self.read(event, &json_text)
    }

    fn is_done(&self) -> bool {
        false
    }

    fn end(&mut self) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        Ok(Vec::new())
    }
}

impl ResponsesStreamParser {
    fn read(
        &mut self,
        event: StreamEvent,
        json_text: &str,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        Ok(match event {
            StreamEvent::OutputTextDelta { delta } | StreamEvent::RefusalDelta { delta } => {
                vec![InferenceStreamEvent::TextDelta { text: delta }]
            }
            StreamEvent::ReasoningTextDelta { delta }
            | StreamEvent::ReasoningSummaryTextDelta { delta } => {
                vec![InferenceStreamEvent::ReasoningDelta { text: delta }]
            }
            StreamEvent::ReasoningSummaryPartAdded { summary_index } => {
                if summary_index > 0.0 {
                    vec![InferenceStreamEvent::ReasoningDelta {
                        text: PART_SEPARATOR.to_owned(),
                    }]
                } else {
                    Vec::new()
                }
            }
            StreamEvent::OutputItemAdded { output_index, item } => {
                self.item_added(output_index, item)?
            }
            StreamEvent::FunctionCallArgumentsDelta {
                output_index,
                delta,
            } => self.arguments_delta(output_index, delta)?,
            StreamEvent::OutputItemDone { output_index, item } => {
                self.item_done(output_index, item)?
            }
            StreamEvent::Finished { response } => {
                let has_tool_calls = !self.tool_indexes.is_empty();
                vec![
                    InferenceStreamEvent::Finish {
                        stop_reason: stop_reason_of(
                            response.status.as_deref(),
                            response.incomplete_details.as_ref(),
                            has_tool_calls,
                        ),
                    },
                    InferenceStreamEvent::Usage(UsageReport {
                        usage: token_usage_of(response.usage.as_ref()),
                        served_tier_value: response.service_tier.filter(|tier| !tier.is_empty()),
                        served_model_name: response.model.filter(|model| !model.is_empty()),
                    }),
                ]
            }
            StreamEvent::Failed => {
                return Err(UpstreamProtocolError(format!(
                    "The upstream reported an error mid-stream: {json_text}"
                )));
            }
        })
    }

    fn tool_index_of(&self, output_index: f64) -> Option<f64> {
        self.tool_indexes
            .iter()
            .find(|(known, _)| *known == output_index)
            .map(|(_, index)| *index)
    }

    fn item_added(
        &mut self,
        output_index: f64,
        item: Value,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        require_string_type(&item)?;
        let Some(call) = item_of_type::<FunctionCallItem>(item, "function_call") else {
            return Ok(Vec::new());
        };
        let started = self.tool_indexes.len();
        // A stream never starts 2^53 tool calls.
        #[expect(clippy::cast_precision_loss, reason = "a small count")]
        let index = started as f64;
        self.tool_indexes
            .retain(|(known, _)| *known != output_index);
        self.tool_indexes.push((output_index, index));
        Ok(vec![InferenceStreamEvent::ToolCallStart {
            index,
            id: call.call_id,
            name: call.name,
        }])
    }

    fn arguments_delta(
        &mut self,
        output_index: f64,
        delta: String,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        let Some(index) = self.tool_index_of(output_index) else {
            return Err(UpstreamProtocolError(
                "Tool call arguments arrived for no started tool call".to_owned(),
            ));
        };
        if !self.tools_with_deltas.contains(&output_index) {
            self.tools_with_deltas.push(output_index);
        }
        Ok(vec![InferenceStreamEvent::ToolCallDelta {
            index,
            arguments_delta: delta,
        }])
    }

    fn item_done(
        &mut self,
        output_index: f64,
        item: Value,
    ) -> Result<Vec<InferenceStreamEvent>, UpstreamProtocolError> {
        require_string_type(&item)?;
        if let Some(signature) = item_of_type::<ReasoningItem>(item.clone(), "reasoning")
            .and_then(|reasoning| reasoning.encrypted_content)
            .filter(|signature| !signature.is_empty())
        {
            return Ok(vec![InferenceStreamEvent::ReasoningSignature { signature }]);
        }
        let call = item_of_type::<FunctionCallItem>(item, "function_call");
        let index = self.tool_index_of(output_index);
        Ok(match (call, index) {
            (Some(call), Some(index)) if !self.tools_with_deltas.contains(&output_index) => call
                .arguments
                .filter(|arguments| !arguments.is_empty())
                .map(|arguments| InferenceStreamEvent::ToolCallDelta {
                    index,
                    arguments_delta: arguments,
                })
                .into_iter()
                .collect(),
            _ => Vec::new(),
        })
    }
}

/// An output item's `item` must be an object with a string type.
fn require_string_type(item: &Value) -> Result<(), UpstreamProtocolError> {
    if item
        .as_object()
        .is_some_and(|object| object.get("type").is_some_and(Value::is_string))
    {
        return Ok(());
    }
    Err(UpstreamProtocolError(
        "Not a response stream event: its item has no string type".to_owned(),
    ))
}

fn item_of_type<Item: for<'de> Deserialize<'de>>(item: Value, item_type: &str) -> Option<Item> {
    if item.get("type").and_then(Value::as_str) != Some(item_type) {
        return None;
    }
    Item::deserialize(item).ok()
}
