//! Service Tiers, the counterpart of `src/inference/models/service-tier.ts`:
//! gateway names mapped to each Provider's wire value, and dropped where the
//! Upstream Model or Protocol does not take them (ADR 0014).

use std::collections::HashMap;

use crate::inference::models::internal_format::ServiceTier;
use crate::snapshot::models::snapshot::SnapshotUpstreamModel;

/// `PROTOCOLS_WITH_SERVICE_TIERS`.
const PROTOCOLS_WITH_SERVICE_TIERS: [&str; 2] = ["openai-chat", "openai-responses"];

/// `SentServiceTier`.
#[derive(Clone, Debug)]
pub(crate) struct SentServiceTier {
    pub(crate) tier: ServiceTier,
    pub(crate) wire_value: String,
}

/// `serviceTierOfOpenAiClient`.
pub(crate) fn service_tier_of_openai_client(client_value: Option<&str>) -> Option<ServiceTier> {
    match client_value? {
        "priority" | "fast" => Some(ServiceTier::Fast),
        "flex" => Some(ServiceTier::Flex),
        _ => None,
    }
}

/// `serviceTierSentTo`.
pub(crate) fn service_tier_sent_to(
    tier: Option<ServiceTier>,
    upstream_model: &SnapshotUpstreamModel,
    upstream_protocol: &str,
) -> Option<SentServiceTier> {
    let tier = tier?;
    if !PROTOCOLS_WITH_SERVICE_TIERS.contains(&upstream_protocol)
        || !upstream_model
            .service_tiers
            .iter()
            .any(|offered| offered == tier.as_str())
    {
        return None;
    }
    let wire_value = upstream_model
        .provider
        .service_tier_values
        .get(tier.as_str())?;
    Some(SentServiceTier {
        tier,
        wire_value: wire_value.clone(),
    })
}

/// `serviceTierOfWireValue`: the tier an upstream reports serving.
pub(crate) fn service_tier_of_wire_value(
    reported: &str,
    service_tier_values: &HashMap<String, String>,
) -> Option<ServiceTier> {
    [ServiceTier::Fast, ServiceTier::Flex]
        .into_iter()
        .find(|tier| service_tier_values.get(tier.as_str()).map(String::as_str) == Some(reported))
}
