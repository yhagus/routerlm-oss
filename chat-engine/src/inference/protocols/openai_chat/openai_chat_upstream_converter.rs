//! OpenAI Chat Completions toward an upstream, the counterpart of
//! `src/inference/protocols/openai-chat/openai-chat-upstream-converter.ts`.
//! Keys are written in Nest's order and numbers as JavaScript writes them, so
//! the body is byte-identical to Nest's (ADR 0043), quirks included (ADR 0046).
//! Cache markers join with the clients that set them.

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{
    AssistantContentPart, FunctionTool, ImageSource, InferenceMessage, InferenceRequest,
    InferenceResponse, ReasoningEffort, ResponseFormat, ToolCallPart, ToolChoice, UserContentPart,
};
use crate::inference::protocols::openai_chat::openai_chat_usage::{
    OpenAiUsage, stop_reason_of, token_usage_of,
};
use crate::inference::protocols::upstream_protocol_converter::{
    UpstreamHttpRequest, UpstreamProtocolConverter, UpstreamProtocolError, UpstreamTarget,
};
use crate::libs::models::js_json::to_js_json;
use crate::snapshot::models::snapshot::{
    ReasoningAsThinking, ReasoningContentInHistory, StoredProviderQuirks,
};
use crate::usage::models::usage_job::SentParameters;

const CHAT_COMPLETIONS_PATH: &str = "/chat/completions";
const REASONING_PLACEHOLDER: &str = " ";
const DEFAULT_SYSTEM_PROMPT: &str = "You are a helpful assistant.";

pub(crate) struct OpenAiChatUpstreamConverter;

pub(crate) static OPENAI_CHAT_UPSTREAM_CONVERTER: OpenAiChatUpstreamConverter =
    OpenAiChatUpstreamConverter;

impl UpstreamProtocolConverter for OpenAiChatUpstreamConverter {
    fn protocol(&self) -> &'static str {
        "openai-chat"
    }

    fn write_request(
        &self,
        request: &InferenceRequest,
        target: &UpstreamTarget,
    ) -> UpstreamHttpRequest {
        let quirks = &target.quirks;
        let mut messages: Vec<Value> = system_texts_of(request, quirks)
            .into_iter()
            .map(|text| json!({ "role": "system", "content": text }))
            .collect();
        messages.extend(
            request
                .messages
                .iter()
                .map(|message| write_message(message, quirks)),
        );

        let mut body = Map::new();
        body.insert("model".to_owned(), json!(target.upstream_model_id));
        body.insert("messages".to_owned(), Value::Array(messages));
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
                "response_format".to_owned(),
                write_response_format(response_format),
            );
        }
        let requested_effort = request.reasoning.and_then(|reasoning| reasoning.effort);
        let sent_effort = match &quirks.reasoning_as_thinking {
            Some(as_thinking) => effort_sent_as_thinking(requested_effort, target, as_thinking),
            None => requested_effort,
        };
        if let Some(as_thinking) = &quirks.reasoning_as_thinking {
            body.insert(
                "thinking".to_owned(),
                write_thinking(sent_effort, as_thinking),
            );
        } else if let Some(effort) = sent_effort {
            body.insert("reasoning_effort".to_owned(), json!(effort.as_str()));
        }
        if let Some(max_output_tokens) = request.max_output_tokens {
            let name = if quirks.uses_max_completion_tokens == Some(true) {
                "max_completion_tokens"
            } else {
                "max_tokens"
            };
            body.insert(name.to_owned(), json!(max_output_tokens));
        }
        if let Some(temperature) = request.temperature {
            body.insert("temperature".to_owned(), json!(temperature));
        }
        if let Some(top_p) = request.top_p {
            body.insert("top_p".to_owned(), json!(top_p));
        }
        if let Some(stop_sequences) = &request.stop_sequences {
            body.insert("stop".to_owned(), json!(stop_sequences));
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
        let is_answered_as_stream = request.stream.is_none() && quirks.always_streams == Some(true);
        if request.stream.is_some() || is_answered_as_stream {
            body.insert("stream".to_owned(), json!(true));
            body.insert(
                "stream_options".to_owned(),
                json!({ "include_usage": true }),
            );
        }
        UpstreamHttpRequest {
            url: format!(
                "{}{CHAT_COMPLETIONS_PATH}",
                target.base_url.trim_end_matches('/')
            ),
            headers: vec![("content-type".to_owned(), "application/json".to_owned())],
            body: to_js_json(&Value::Object(body)),
            sent_parameters: SentParameters {
                max_output_tokens: request.max_output_tokens,
                reasoning_effort: sent_effort,
                thinking_budget_tokens: None,
            },
            is_answered_as_stream,
        }
    }

    fn parse_response(&self, body: Value) -> Result<InferenceResponse, UpstreamProtocolError> {
        let completion = Completion::deserialize(body)
            .map_err(|error| UpstreamProtocolError(format!("Not a chat completion: {error}")))?;
        let Some(choice) = completion.choices.into_iter().next() else {
            return Err(UpstreamProtocolError(
                "Not a chat completion: it has no choices".to_owned(),
            ));
        };
        let mut content = Vec::new();
        if let Some(reasoning) = choice
            .message
            .reasoning_content
            .filter(|text| !text.is_empty())
        {
            content.push(AssistantContentPart::Reasoning { text: reasoning });
        }
        if let Some(text) = choice.message.content.filter(|text| !text.is_empty()) {
            content.push(AssistantContentPart::Text(
                crate::inference::models::internal_format::TextPart { text },
            ));
        }
        for call in choice.message.tool_calls.unwrap_or_default() {
            content.push(AssistantContentPart::ToolCall(ToolCallPart {
                id: call.id,
                name: call.function.name,
                arguments: call.function.arguments,
            }));
        }
        let usage = completion.usage.or(choice.usage);
        Ok(InferenceResponse {
            content,
            stop_reason: stop_reason_of(&choice.finish_reason),
            usage: token_usage_of(usage.as_ref()),
            served_tier_value: completion.service_tier.filter(|tier| !tier.is_empty()),
            served_model_name: completion.model.filter(|model| !model.is_empty()),
        })
    }
}

/// `completionSchema`.
#[derive(Deserialize)]
struct Completion {
    choices: Vec<Choice>,
    usage: Option<OpenAiUsage>,
    service_tier: Option<String>,
    model: Option<String>,
}

#[derive(Deserialize)]
struct Choice {
    message: CompletionMessage,
    finish_reason: String,
    usage: Option<OpenAiUsage>,
}

#[derive(Deserialize)]
struct CompletionMessage {
    content: Option<String>,
    reasoning_content: Option<String>,
    tool_calls: Option<Vec<CompletionToolCall>>,
}

#[derive(Deserialize)]
struct CompletionToolCall {
    id: String,
    function: CompletionFunction,
}

#[derive(Deserialize)]
struct CompletionFunction {
    name: String,
    arguments: String,
}

/// `systemPartsOf`: the system prompt, or the default one for Providers that
/// need one (`alwaysSendsSystem`).
fn system_texts_of(request: &InferenceRequest, quirks: &StoredProviderQuirks) -> Vec<String> {
    if !request.system.is_empty() {
        return request
            .system
            .iter()
            .map(|part| part.text.clone())
            .collect();
    }
    if quirks.always_sends_system == Some(true) {
        return vec![DEFAULT_SYSTEM_PROMPT.to_owned()];
    }
    Vec::new()
}

fn effort_sent_as_thinking(
    effort: Option<ReasoningEffort>,
    target: &UpstreamTarget,
    as_thinking: &ReasoningAsThinking,
) -> Option<ReasoningEffort> {
    let is_without_effort = as_thinking
        .upstream_models_without_effort
        .as_ref()
        .is_some_and(|models| models.contains(&target.upstream_model_id));
    if is_without_effort { None } else { effort }
}

fn write_thinking(effort: Option<ReasoningEffort>, as_thinking: &ReasoningAsThinking) -> Value {
    let mut thinking = Map::new();
    thinking.insert("type".to_owned(), json!("enabled"));
    if let Some(value) = effort.and_then(|effort| as_thinking.efforts.get(effort.as_str())) {
        thinking.insert("effort".to_owned(), json!(value));
    }
    Value::Object(thinking)
}

fn write_message(message: &InferenceMessage, quirks: &StoredProviderQuirks) -> Value {
    match message {
        InferenceMessage::User { content } => {
            json!({ "role": "user", "content": write_user_content(content) })
        }
        InferenceMessage::Tool {
            tool_call_id,
            content,
        } => json!({
            "role": "tool",
            "tool_call_id": tool_call_id,
            "content": write_user_content(content),
        }),
        InferenceMessage::Assistant { content } => write_assistant_message(content, quirks),
    }
}

fn write_user_content(content: &[UserContentPart]) -> Value {
    if let [UserContentPart::Text(only)] = content {
        return json!(only.text);
    }
    Value::Array(
        content
            .iter()
            .map(|part| match part {
                UserContentPart::Text(text) => json!({ "type": "text", "text": text.text }),
                UserContentPart::Image { source } => {
                    json!({ "type": "image_url", "image_url": { "url": image_url_of(source) } })
                }
            })
            .collect(),
    )
}

fn image_url_of(source: &ImageSource) -> String {
    match source {
        ImageSource::Url { url } => url.clone(),
        ImageSource::Base64 { media_type, data } => format!("data:{media_type};base64,{data}"),
    }
}

fn write_assistant_message(
    content: &[AssistantContentPart],
    quirks: &StoredProviderQuirks,
) -> Value {
    let mut reasoning = String::new();
    let mut text = String::new();
    let mut tool_calls = Vec::new();
    for part in content {
        match part {
            AssistantContentPart::Reasoning { text: reasoned } => reasoning.push_str(reasoned),
            AssistantContentPart::Text(part) => text.push_str(&part.text),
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
    if must_carry_reasoning(quirks, !tool_calls.is_empty()) {
        let carried = if reasoning.is_empty() {
            REASONING_PLACEHOLDER.to_owned()
        } else {
            reasoning
        };
        message.insert("reasoning_content".to_owned(), json!(carried));
    }
    if !tool_calls.is_empty() {
        message.insert(
            "tool_calls".to_owned(),
            Value::Array(
                tool_calls
                    .into_iter()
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

fn must_carry_reasoning(quirks: &StoredProviderQuirks, has_tool_calls: bool) -> bool {
    match quirks.reasoning_content_in_history {
        Some(ReasoningContentInHistory::AllAssistantTurns) => true,
        Some(ReasoningContentInHistory::ToolCallTurns) => has_tool_calls,
        None => false,
    }
}

fn write_tool(tool: &FunctionTool) -> Value {
    let mut definition = Map::new();
    definition.insert("name".to_owned(), json!(tool.name));
    if let Some(description) = &tool.description {
        definition.insert("description".to_owned(), json!(description));
    }
    definition.insert(
        "parameters".to_owned(),
        Value::Object(tool.parameters.clone()),
    );
    if let Some(strict) = tool.strict {
        definition.insert("strict".to_owned(), json!(strict));
    }
    json!({ "type": "function", "function": definition })
}

fn write_tool_choice(choice: &ToolChoice) -> Value {
    match choice {
        ToolChoice::Auto => json!("auto"),
        ToolChoice::None => json!("none"),
        ToolChoice::Required => json!("required"),
        ToolChoice::Tool { name } => json!({ "type": "function", "function": { "name": name } }),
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
            let mut json_schema = Map::new();
            json_schema.insert("name".to_owned(), json!(name));
            json_schema.insert("schema".to_owned(), Value::Object(schema.clone()));
            if let Some(strict) = strict {
                json_schema.insert("strict".to_owned(), json!(strict));
            }
            json!({ "type": "json_schema", "json_schema": json_schema })
        }
    }
}
