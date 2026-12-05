//! Gathers a streamed answer into one, the counterpart of
//! `src/inference/protocols/gather-stream.ts`: used for Providers that only
//! stream (`alwaysStreams`) when the client asked for one answer.

use crate::inference::models::internal_format::{
    AssistantContentPart, InferenceResponse, InferenceStreamEvent, StopReason, TextPart,
    ToolCallPart, UsageReport,
};

/// `gatherStream`, one event at a time.
pub(crate) struct StreamGatherer {
    content: Vec<AssistantContentPart>,
    /// Stream tool call index to its position in `content`.
    tool_call_positions: Vec<(f64, usize)>,
    stop_reason: StopReason,
    usage: UsageReport,
}

impl Default for StreamGatherer {
    fn default() -> Self {
        Self {
            content: Vec::new(),
            tool_call_positions: Vec::new(),
            stop_reason: StopReason::End,
            usage: UsageReport::default(),
        }
    }
}

impl StreamGatherer {
    pub(crate) fn push(&mut self, event: InferenceStreamEvent) {
        match event {
            InferenceStreamEvent::TextDelta { text } => match self.content.last_mut() {
                Some(AssistantContentPart::Text(last)) => last.text.push_str(&text),
                _ => self
                    .content
                    .push(AssistantContentPart::Text(TextPart::new(text))),
            },
            InferenceStreamEvent::ReasoningDelta { text } => match self.content.last_mut() {
                Some(AssistantContentPart::Reasoning {
                    text: last,
                    signature: None,
                }) => last.push_str(&text),
                _ => self.content.push(AssistantContentPart::Reasoning {
                    text,
                    signature: None,
                }),
            },
            InferenceStreamEvent::ReasoningSignature { signature } => {
                match self.content.last_mut() {
                    Some(AssistantContentPart::Reasoning {
                        signature: last @ None,
                        ..
                    }) => *last = Some(signature),
                    _ => self.content.push(AssistantContentPart::Reasoning {
                        text: String::new(),
                        signature: Some(signature),
                    }),
                }
            }
            InferenceStreamEvent::ToolCallStart { index, id, name } => {
                self.tool_call_positions
                    .retain(|(known, _)| *known != index);
                self.tool_call_positions.push((index, self.content.len()));
                self.content
                    .push(AssistantContentPart::ToolCall(ToolCallPart {
                        id,
                        name,
                        arguments: String::new(),
                    }));
            }
            InferenceStreamEvent::ToolCallDelta {
                index,
                arguments_delta,
            } => {
                let position = self
                    .tool_call_positions
                    .iter()
                    .find(|(known, _)| *known == index)
                    .map(|(_, position)| *position);
                if let Some(AssistantContentPart::ToolCall(call)) =
                    position.and_then(|position| self.content.get_mut(position))
                {
                    call.arguments.push_str(&arguments_delta);
                }
            }
            InferenceStreamEvent::Finish { stop_reason } => self.stop_reason = stop_reason,
            InferenceStreamEvent::Usage(report) => self.usage = report,
        }
    }

    pub(crate) fn finish(self) -> InferenceResponse {
        InferenceResponse {
            content: self.content,
            stop_reason: self.stop_reason,
            usage: self.usage.usage,
            served_tier_value: self.usage.served_tier_value.filter(|tier| !tier.is_empty()),
            served_model_name: self.usage.served_model_name.filter(|name| !name.is_empty()),
        }
    }
}
