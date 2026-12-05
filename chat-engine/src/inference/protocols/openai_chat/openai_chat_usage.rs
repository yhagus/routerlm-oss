//! Token usage and finish reasons on OpenAI Chat Completions, the counterpart
//! of `src/inference/protocols/openai-chat/openai-chat-usage.ts`.

use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::inference::models::internal_format::{StopReason, TokenUsage};

/// `usageSchema`: every count may be absent or `null`.
#[derive(Clone, Debug, Default, Deserialize)]
pub(crate) struct OpenAiUsage {
    prompt_tokens: Option<f64>,
    completion_tokens: Option<f64>,
    prompt_tokens_details: Option<PromptTokensDetails>,
    completion_tokens_details: Option<CompletionTokensDetails>,
    prompt_cache_hit_tokens: Option<f64>,
    cached_tokens: Option<f64>,
    credit: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
struct PromptTokensDetails {
    cached_tokens: Option<f64>,
    cache_creation_input_tokens: Option<f64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
struct CompletionTokensDetails {
    reasoning_tokens: Option<f64>,
}

/// `tokenUsageOf`: input tokens exclude cached ones; a count the upstream did
/// not report stays `None` (ADR 0047).
pub(crate) fn token_usage_of(usage: Option<&OpenAiUsage>) -> TokenUsage {
    let prompt_tokens = usage.and_then(|usage| usage.prompt_tokens);
    let cache_read_tokens = usage
        .and_then(|usage| {
            usage
                .prompt_tokens_details
                .as_ref()
                .and_then(|details| details.cached_tokens)
                .or(usage.cached_tokens)
                .or(usage.prompt_cache_hit_tokens)
        })
        .or(prompt_tokens.map(|_| 0.0));
    let cache_write_tokens = usage.map(|usage| {
        usage
            .prompt_tokens_details
            .as_ref()
            .and_then(|details| details.cache_creation_input_tokens)
            .unwrap_or(0.0)
    });
    TokenUsage {
        input_tokens: prompt_tokens.map(|prompt_tokens| {
            prompt_tokens - cache_read_tokens.unwrap_or(0.0) - cache_write_tokens.unwrap_or(0.0)
        }),
        output_tokens: usage.and_then(|usage| usage.completion_tokens),
        cache_read_tokens,
        cache_write_tokens,
        reasoning_tokens: usage.and_then(|usage| {
            usage
                .completion_tokens_details
                .as_ref()
                .and_then(|details| details.reasoning_tokens)
        }),
        credit_cost: usage.and_then(|usage| usage.credit),
    }
}

/// `writeUsage`: the `usage` object of an OpenAI Chat Completions answer.
pub(crate) fn write_usage(usage: &TokenUsage) -> Value {
    let cached_tokens =
        usage.cache_read_tokens.unwrap_or(0.0) + usage.cache_write_tokens.unwrap_or(0.0);
    let prompt_tokens = usage
        .input_tokens
        .map(|input_tokens| input_tokens + cached_tokens);
    let mut written = Map::new();
    written.insert(
        "prompt_tokens".to_owned(),
        json!(prompt_tokens.unwrap_or(0.0)),
    );
    written.insert(
        "completion_tokens".to_owned(),
        json!(usage.output_tokens.unwrap_or(0.0)),
    );
    written.insert(
        "total_tokens".to_owned(),
        json!(prompt_tokens.unwrap_or(0.0) + usage.output_tokens.unwrap_or(0.0)),
    );
    if let Some(cache_read_tokens) = usage.cache_read_tokens {
        written.insert(
            "prompt_tokens_details".to_owned(),
            json!({ "cached_tokens": cache_read_tokens }),
        );
    }
    if let Some(reasoning_tokens) = usage.reasoning_tokens {
        written.insert(
            "completion_tokens_details".to_owned(),
            json!({ "reasoning_tokens": reasoning_tokens }),
        );
    }
    Value::Object(written)
}

/// `stopReasonOf`.
pub(crate) fn stop_reason_of(finish_reason: &str) -> StopReason {
    match finish_reason {
        "stop" => StopReason::End,
        "length" => StopReason::MaxTokens,
        "tool_calls" | "function_call" => StopReason::ToolCalls,
        "content_filter" => StopReason::ContentFilter,
        _ => StopReason::Other,
    }
}

/// `finishReasonOf`.
pub(crate) fn finish_reason_of(stop_reason: StopReason) -> &'static str {
    match stop_reason {
        StopReason::End | StopReason::StopSequence | StopReason::Other => "stop",
        StopReason::MaxTokens => "length",
        StopReason::ToolCalls => "tool_calls",
        StopReason::ContentFilter => "content_filter",
    }
}
