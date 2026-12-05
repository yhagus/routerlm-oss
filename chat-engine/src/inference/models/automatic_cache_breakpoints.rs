//! Cache markers the gateway adds for a Model that asks for them, the
//! counterpart of `src/inference/models/automatic-cache-breakpoints.ts`: the
//! latest turn, the previous turn, the system prompt and the tools, as many
//! as the Provider accepts, and none when the client marked anything itself.
//! Added after the Parameter Policy (ADR 0043).

use crate::inference::models::internal_format::{
    AssistantContentPart, CacheMarker, InferenceMessage, InferenceRequest, TextPart,
    UserContentPart,
};

/// `DEFAULT_CACHE_MARKER_LIMIT`.
pub(crate) const DEFAULT_CACHE_MARKER_LIMIT: usize = 4;

/// The breakpoints in the order they are added, up to the marker limit.
const BREAKPOINTS: [fn(&mut InferenceRequest); 4] = [
    mark_latest_turn,
    mark_previous_turn,
    mark_system_prompt,
    mark_tools,
];

/// `withAutomaticCacheBreakpoints`.
pub(crate) fn with_automatic_cache_breakpoints(
    mut request: InferenceRequest,
    marker_limit: usize,
) -> InferenceRequest {
    if has_cache_markers(&request) {
        return request;
    }
    for add_breakpoint in BREAKPOINTS.iter().take(marker_limit) {
        add_breakpoint(&mut request);
    }
    request
}

fn has_cache_markers(request: &InferenceRequest) -> bool {
    let in_system = request
        .system
        .iter()
        .any(|part| part.cache_marker.is_some());
    let in_tools = request.tools.iter().any(|tool| tool.cache_marker.is_some());
    let in_messages = request.messages.iter().any(|message| match message {
        InferenceMessage::User { content } | InferenceMessage::Tool { content, .. } => {
            content.iter().any(|part| part.cache_marker().is_some())
        }
        InferenceMessage::Assistant { content } => content.iter().any(|part| {
            matches!(
                part,
                AssistantContentPart::Text(TextPart {
                    cache_marker: Some(_),
                    ..
                })
            )
        }),
    });
    in_system || in_tools || in_messages
}

fn mark_tools(request: &mut InferenceRequest) {
    if let Some(last) = request.tools.last_mut() {
        last.cache_marker = Some(CacheMarker::default());
    }
}

fn mark_system_prompt(request: &mut InferenceRequest) {
    let last = request
        .system
        .iter()
        .rposition(|part| !part.text.is_empty());
    if let Some(last) = last {
        request.system[last].cache_marker = Some(CacheMarker::default());
    }
}

fn mark_latest_turn(request: &mut InferenceRequest) {
    if let Some(latest) = request.messages.last_mut() {
        mark_turn(latest);
    }
}

fn mark_previous_turn(request: &mut InferenceRequest) {
    if let Some(previous) = previous_turn_index(&request.messages) {
        mark_turn(&mut request.messages[previous]);
    }
}

/// `previousTurnIndex`: the last non-assistant message before the last
/// assistant message.
fn previous_turn_index(messages: &[InferenceMessage]) -> Option<usize> {
    let is_assistant =
        |message: &InferenceMessage| matches!(message, InferenceMessage::Assistant { .. });
    let last_assistant = messages.iter().rposition(is_assistant)?;
    messages[..last_assistant]
        .iter()
        .rposition(|message| !is_assistant(message))
}

/// `withTurnMarked`: the last part written upstream (no empty text).
fn mark_turn(message: &mut InferenceMessage) {
    match message {
        InferenceMessage::User { content } | InferenceMessage::Tool { content, .. } => {
            let last = content.iter().rposition(|part| match part {
                UserContentPart::Text(text) => !text.text.is_empty(),
                UserContentPart::Image { .. } => true,
            });
            match last.and_then(|last| content.get_mut(last)) {
                Some(UserContentPart::Text(text)) => {
                    text.cache_marker = Some(CacheMarker::default());
                }
                Some(UserContentPart::Image { cache_marker, .. }) => {
                    *cache_marker = Some(CacheMarker::default());
                }
                None => {}
            }
        }
        InferenceMessage::Assistant { content } => {
            let last_text = content.iter().rposition(
                |part| matches!(part, AssistantContentPart::Text(text) if !text.text.is_empty()),
            );
            if let Some(AssistantContentPart::Text(text)) =
                last_text.and_then(|last| content.get_mut(last))
            {
                text.cache_marker = Some(CacheMarker::default());
            }
        }
    }
}
