use std::collections::HashMap;

use crate::inference::models::internal_format::ServiceTier;
use crate::snapshot::models::snapshot::SnapshotUpstreamModel;

const PROTOCOLS_WITH_SERVICE_TIERS: [&str; 2] = ["openai-chat", "openai-responses"];

#[derive(Clone, Debug)]
pub(crate) struct SentServiceTier {
    pub(crate) tier: ServiceTier,
    pub(crate) wire_value: String,
}

pub(crate) fn service_tier_of_openai_client(client_value: Option<&str>) -> Option<ServiceTier> {
    match client_value? {
        "priority" | "fast" => Some(ServiceTier::Fast),
        "flex" => Some(ServiceTier::Flex),
        _ => None,
    }
}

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

pub(crate) fn service_tier_of_wire_value(
    reported: &str,
    service_tier_values: &HashMap<String, String>,
) -> Option<ServiceTier> {
    [ServiceTier::Fast, ServiceTier::Flex]
        .into_iter()
        .find(|tier| service_tier_values.get(tier.as_str()).map(String::as_str) == Some(reported))
}
