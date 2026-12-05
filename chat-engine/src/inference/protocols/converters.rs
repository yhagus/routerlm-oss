//! The converters the engine speaks, the counterpart of
//! `src/inference/protocols/converters.ts`. Anthropic Messages and OpenAI
//! Responses join with their tickets.

use crate::inference::protocols::openai_chat::openai_chat_upstream_converter::OPENAI_CHAT_UPSTREAM_CONVERTER;
use crate::inference::protocols::upstream_protocol_converter::UpstreamProtocolConverter;
use crate::snapshot::models::snapshot::{AuthStyle, StoredProviderQuirks};

/// `UPSTREAM_PROTOCOL_CONVERTERS[protocol]`.
pub(crate) fn upstream_protocol_converter(
    protocol: &str,
) -> Option<&'static dyn UpstreamProtocolConverter> {
    match protocol {
        "openai-chat" => Some(&OPENAI_CHAT_UPSTREAM_CONVERTER),
        _ => None,
    }
}

/// `upstreamAuthHeaders`.
pub(crate) fn upstream_auth_headers(
    auth_style: AuthStyle,
    provider_account_key: &str,
) -> (String, String) {
    match auth_style {
        AuthStyle::Bearer => (
            "authorization".to_owned(),
            format!("Bearer {provider_account_key}"),
        ),
        AuthStyle::XApiKey => ("x-api-key".to_owned(), provider_account_key.to_owned()),
    }
}

/// `quirksSentThrough`: only the quirks the Protocol understands. The engine
/// reads only quirks of OpenAI Chat Completions and of every Protocol so far.
pub(crate) fn quirks_sent_through(
    protocol: &str,
    quirks: &StoredProviderQuirks,
) -> StoredProviderQuirks {
    if protocol == "openai-chat" {
        return quirks.clone();
    }
    StoredProviderQuirks {
        exhausted_error_codes: quirks.exhausted_error_codes.clone(),
        not_in_plan_error_codes: quirks.not_in_plan_error_codes.clone(),
        ..StoredProviderQuirks::default()
    }
}
