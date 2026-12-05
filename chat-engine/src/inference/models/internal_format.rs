//! The one request and response format every Protocol converts through (ADR
//! 0002), the counterpart of `src/inference/models/internal-format.ts`.
//! Numbers stay `f64`, as JavaScript holds them, so they are written back
//! exactly as Nest writes them.

use serde_json::{Map, Value};

// Cache markers (`CacheMarker`) join the format with the Anthropic Messages
// client and automatic cache breakpoints; the OpenAI chat client never sets one.

#[derive(Clone, Debug)]
pub(crate) struct TextPart {
    pub(crate) text: String,
}

#[derive(Clone, Debug)]
pub(crate) enum ImageSource {
    Url { url: String },
    Base64 { media_type: String, data: String },
}

#[derive(Clone, Debug)]
pub(crate) enum UserContentPart {
    Text(TextPart),
    Image { source: ImageSource },
}

#[derive(Clone, Debug)]
pub(crate) struct ToolCallPart {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) arguments: String,
}

#[derive(Clone, Debug)]
pub(crate) enum AssistantContentPart {
    Text(TextPart),
    Reasoning { text: String },
    ToolCall(ToolCallPart),
}

#[derive(Clone, Debug)]
pub(crate) enum InferenceMessage {
    User {
        content: Vec<UserContentPart>,
    },
    Assistant {
        content: Vec<AssistantContentPart>,
    },
    Tool {
        tool_call_id: String,
        content: Vec<UserContentPart>,
    },
}

#[derive(Clone, Debug)]
pub(crate) struct FunctionTool {
    pub(crate) name: String,
    pub(crate) description: Option<String>,
    pub(crate) parameters: Map<String, Value>,
    pub(crate) strict: Option<bool>,
}

#[derive(Clone, Debug)]
pub(crate) enum ToolChoice {
    Auto,
    None,
    Required,
    Tool { name: String },
}

#[derive(Clone, Debug)]
pub(crate) enum ResponseFormat {
    Text,
    JsonObject,
    JsonSchema {
        name: String,
        schema: Map<String, Value>,
        strict: Option<bool>,
    },
}

/// `REASONING_EFFORTS`, lowest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum ReasoningEffort {
    None,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
}

impl ReasoningEffort {
    pub(crate) const ALL: [(&'static str, Self); 6] = [
        ("none", Self::None),
        ("minimal", Self::Minimal),
        ("low", Self::Low),
        ("medium", Self::Medium),
        ("high", Self::High),
        ("xhigh", Self::Xhigh),
    ];

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Minimal => "minimal",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Xhigh => "xhigh",
        }
    }

    pub(crate) fn of(name: &str) -> Option<Self> {
        Self::ALL
            .iter()
            .find(|(candidate, _)| *candidate == name)
            .map(|(_, effort)| *effort)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Reasoning {
    pub(crate) effort: Option<ReasoningEffort>,
    pub(crate) budget_tokens: Option<f64>,
}

/// `SERVICE_TIERS`: the gateway's names for Provider service tiers (ADR 0014).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ServiceTier {
    Fast,
    Flex,
}

impl ServiceTier {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Fast => "fast",
            Self::Flex => "flex",
        }
    }

    pub(crate) fn of(name: &str) -> Option<Self> {
        match name {
            "fast" => Some(Self::Fast),
            "flex" => Some(Self::Flex),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct StreamOptions {
    #[expect(dead_code, reason = "read by the client stream writer (#128)")]
    pub(crate) includes_usage: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct InferenceRequest {
    pub(crate) model: String,
    pub(crate) system: Vec<TextPart>,
    pub(crate) messages: Vec<InferenceMessage>,
    pub(crate) tools: Vec<FunctionTool>,
    pub(crate) tool_choice: Option<ToolChoice>,
    pub(crate) parallel_tool_calls: Option<bool>,
    pub(crate) response_format: Option<ResponseFormat>,
    pub(crate) reasoning: Option<Reasoning>,
    pub(crate) max_output_tokens: Option<f64>,
    pub(crate) temperature: Option<f64>,
    pub(crate) top_p: Option<f64>,
    pub(crate) stop_sequences: Option<Vec<String>>,
    pub(crate) service_tier: Option<ServiceTier>,
    pub(crate) prompt_cache_key: Option<String>,
    /// `None` for a request answered in one body.
    pub(crate) stream: Option<StreamOptions>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StopReason {
    End,
    MaxTokens,
    ToolCalls,
    #[expect(
        dead_code,
        reason = "reported by the Anthropic Messages upstream converter"
    )]
    StopSequence,
    ContentFilter,
    Other,
}

/// `TokenUsage`: what the upstream reported; a missing count is `None` (ADR 0047).
#[derive(Clone, Copy, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TokenUsage {
    pub(crate) input_tokens: Option<f64>,
    pub(crate) output_tokens: Option<f64>,
    pub(crate) cache_read_tokens: Option<f64>,
    pub(crate) cache_write_tokens: Option<f64>,
    pub(crate) reasoning_tokens: Option<f64>,
    pub(crate) credit_cost: Option<f64>,
}

#[derive(Clone, Debug)]
pub(crate) struct InferenceResponse {
    pub(crate) content: Vec<AssistantContentPart>,
    pub(crate) stop_reason: StopReason,
    pub(crate) usage: TokenUsage,
    pub(crate) served_tier_value: Option<String>,
    pub(crate) served_model_name: Option<String>,
}
