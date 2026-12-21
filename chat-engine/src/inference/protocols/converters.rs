use crate::inference::protocols::anthropic_messages::anthropic_messages_upstream_converter::ANTHROPIC_MESSAGES_UPSTREAM_CONVERTER;
use crate::inference::protocols::google_interactions::google_interactions_upstream_converter::GOOGLE_INTERACTIONS_UPSTREAM_CONVERTER;
use crate::inference::protocols::openai_chat::openai_chat_upstream_converter::OPENAI_CHAT_UPSTREAM_CONVERTER;
use crate::inference::protocols::openai_responses::openai_responses_upstream_converter::OPENAI_RESPONSES_UPSTREAM_CONVERTER;
use crate::inference::protocols::perch::perch_upstream_converter::PERCH_UPSTREAM_CONVERTER;
use crate::inference::protocols::upstream_protocol_converter::UpstreamProtocolConverter;
use crate::snapshot::models::snapshot::{AuthStyle, StoredProviderQuirks};

pub(crate) fn upstream_protocol_converter(
    protocol: &str,
) -> Option<&'static dyn UpstreamProtocolConverter> {
    match protocol {
        "openai-chat" => Some(&OPENAI_CHAT_UPSTREAM_CONVERTER),
        "anthropic-messages" => Some(&ANTHROPIC_MESSAGES_UPSTREAM_CONVERTER),
        "openai-responses" => Some(&OPENAI_RESPONSES_UPSTREAM_CONVERTER),
        "google-interactions" => Some(&GOOGLE_INTERACTIONS_UPSTREAM_CONVERTER),
        "perch" => Some(&PERCH_UPSTREAM_CONVERTER),
        _ => None,
    }
}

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
        AuthStyle::PerchSession => (
            "authorization".to_owned(),
            format!("Bearer {provider_account_key}"),
        ),
    }
}

pub(crate) fn quirks_sent_through(
    protocol: &str,
    quirks: &StoredProviderQuirks,
) -> StoredProviderQuirks {
    let of_every_protocol = StoredProviderQuirks {
        exhausted_error_codes: quirks.exhausted_error_codes.clone(),
        not_in_plan_error_codes: quirks.not_in_plan_error_codes.clone(),
        ..StoredProviderQuirks::default()
    };
    match protocol {
        "openai-chat" => StoredProviderQuirks {
            dropped_parameters: quirks.dropped_parameters.clone(),
            reasoning_content_in_history: quirks.reasoning_content_in_history,
            accepts_cache_control: quirks.accepts_cache_control,
            reasoning_as_thinking: quirks.reasoning_as_thinking.clone(),
            forwards_client_prompt_cache_key: quirks.forwards_client_prompt_cache_key,
            accepts_prompt_cache_key: quirks.accepts_prompt_cache_key,
            always_streams: quirks.always_streams,
            always_sends_system: quirks.always_sends_system,
            vercel_providers_by_model: quirks.vercel_providers_by_model.clone(),
            uses_max_completion_tokens: quirks.uses_max_completion_tokens,
            forwarded_client_headers: quirks.forwarded_client_headers.clone(),
            fixed_headers: quirks.fixed_headers.clone(),
            ..of_every_protocol
        },
        "anthropic-messages" => StoredProviderQuirks {
            cache_marker_limit: quirks.cache_marker_limit,
            ..of_every_protocol
        },
        "openai-responses" => StoredProviderQuirks {
            forwards_client_prompt_cache_key: quirks.forwards_client_prompt_cache_key,
            accepts_prompt_cache_key: quirks.accepts_prompt_cache_key,
            always_streams: quirks.always_streams,
            includes_encrypted_reasoning: quirks.includes_encrypted_reasoning,
            system_as_developer_message: quirks.system_as_developer_message,
            dropped_parameters: quirks.dropped_parameters.clone(),
            ..of_every_protocol
        },
        "google-interactions" => StoredProviderQuirks {
            dropped_parameters: quirks.dropped_parameters.clone(),
            ..of_every_protocol
        },
        "perch" => StoredProviderQuirks {
            fixed_headers: quirks.fixed_headers.clone(),
            ..of_every_protocol
        },
        _ => of_every_protocol,
    }
}
