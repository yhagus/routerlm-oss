//! The routing snapshot, the counterpart of `src/snapshot/models/snapshot.ts`,
//! built from the published blob (`docs/chat-engine/snapshot-format.md`).
//! The blob is normalized; this rebuilds Nest's linked shape and its indexes
//! (API Keys by key id, Models by name, Upstream Models by id and by Provider
//! slug), so lookups read like Nest's.

use std::collections::HashMap;
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Map, Value};
use thiserror::Error;

/// A snapshot whose references do not resolve: refused, so the engine keeps
/// the one it holds.
#[derive(Debug, Error)]
pub(crate) enum SnapshotShapeError {
    #[error("Upstream Model {upstream_model} refers to the unknown Provider {provider}")]
    UnknownProvider {
        upstream_model: String,
        provider: String,
    },
    #[error("a Route of the Model {model} refers to the unknown Upstream Model {upstream_model}")]
    UnknownUpstreamModel {
        model: String,
        upstream_model: String,
    },
}

#[derive(Debug)]
pub(crate) struct Snapshot {
    pub(crate) api_keys_by_key_id: HashMap<String, SnapshotApiKey>,
    pub(crate) models_by_name: HashMap<String, SnapshotModel>,
    /// Provider slug, then `upstreamModelId`: Direct Upstream Access names and
    /// the served model a response reports.
    pub(crate) upstream_models_by_provider_slug:
        HashMap<String, HashMap<String, Arc<SnapshotUpstreamModel>>>,
    pub(crate) captures_prompts: bool,
    /// ADR 0030: whether upstream calls may reach loopback, private or
    /// link-local addresses.
    pub(crate) allows_private_upstreams: bool,
    /// How long an Affinity lives after its last use.
    pub(crate) affinity_idle_minutes: u64,
    /// How long a request waits for its bound Provider Account's slot.
    pub(crate) affinity_grace_seconds: u64,
    /// How long a kept Response Cache answer lives.
    pub(crate) response_cache_ttl_seconds: u64,
    /// How long a request waits for a Concurrency Limit slot.
    pub(crate) concurrency_wait_seconds: u64,
    /// Upstream Models by id: the current Concurrency Limit of a Provider Account.
    pub(crate) upstream_models_by_id: HashMap<String, Arc<SnapshotUpstreamModel>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotApiKey {
    pub(crate) key_id: String,
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) hash: String,
    pub(crate) expires_at: Option<String>,
    pub(crate) allowed_model_ids: Vec<String>,
    pub(crate) allowed_model_group_ids: Vec<String>,
    pub(crate) has_direct_upstream_access: bool,
    pub(crate) customer: Option<KeyCustomer>,
    pub(crate) has_response_cache: bool,
    pub(crate) spend_limit: Option<f64>,
    pub(crate) request_rate: Option<u64>,
    pub(crate) concurrency_limit: Option<u64>,
}

/// `KeyCustomer` (`src/api-keys/models/api-key.ts`).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeyCustomer {
    pub(crate) integration_id: String,
    pub(crate) integration_name: String,
    pub(crate) integration_allowance: ModelAllowance,
    pub(crate) integration_has_direct_upstream_access: bool,
    pub(crate) customer_id: String,
}

/// `ModelAllowance` (`src/libs/models/allowed-models.ts`).
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ModelAllowance {
    pub(crate) allowed_model_ids: Vec<String>,
    pub(crate) allowed_model_group_ids: Vec<String>,
}

#[derive(Debug)]
pub(crate) struct SnapshotProvider {
    pub(crate) slug: String,
    pub(crate) name: String,
    pub(crate) endpoints: Vec<SnapshotEndpoint>,
    pub(crate) auth_style: AuthStyle,
    /// The stored quirks, or why they are invalid (ADR 0071).
    pub(crate) quirks: Result<StoredProviderQuirks, String>,
    /// `ServiceTierValues`: service tier name to the value sent upstream.
    pub(crate) service_tier_values: HashMap<String, String>,
    pub(crate) is_usable: bool,
    pub(crate) provider_accounts: Vec<SnapshotProviderAccount>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotEndpoint {
    pub(crate) kind: String,
    pub(crate) protocol: String,
    pub(crate) base_url: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum AuthStyle {
    Bearer,
    XApiKey,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotProviderAccount {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) credential: ProviderAccountCredentialSource,
    pub(crate) priority: i64,
    pub(crate) is_enabled: bool,
    pub(crate) plan: Option<String>,
    pub(crate) pays_beyond_plan: bool,
    pub(crate) concurrency_limit: Option<u64>,
}

/// How an account authenticates: a key encrypted with `ENCRYPTION_KEY`, or an
/// OAuth Login whose token only Nest's internal API hands out.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum ProviderAccountCredentialSource {
    #[serde(rename_all = "camelCase")]
    ApiKey {
        encrypted_key: String,
    },
    OauthLogin,
}

/// `StoredProviderQuirks` (`src/catalog/schemas/catalog.schema.ts`): the
/// flags the chat converters read.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StoredProviderQuirks {
    pub(crate) reasoning_content_in_history: Option<ReasoningContentInHistory>,
    pub(crate) accepts_cache_control: Option<bool>,
    pub(crate) reasoning_as_thinking: Option<ReasoningAsThinking>,
    pub(crate) forwards_client_prompt_cache_key: Option<bool>,
    pub(crate) accepts_prompt_cache_key: Option<bool>,
    pub(crate) always_streams: Option<bool>,
    pub(crate) always_sends_system: Option<bool>,
    pub(crate) includes_encrypted_reasoning: Option<bool>,
    pub(crate) system_as_developer_message: Option<bool>,
    pub(crate) dropped_parameters: Option<Vec<String>>,
    pub(crate) cache_marker_limit: Option<usize>,
    pub(crate) uses_max_completion_tokens: Option<bool>,
    pub(crate) forwarded_client_headers: Option<Vec<String>>,
    /// Kept in stored order: later headers override earlier ones by name.
    pub(crate) fixed_headers: Option<Map<String, Value>>,
    pub(crate) exhausted_error_codes: Option<Vec<ProviderErrorCode>>,
    pub(crate) not_in_plan_error_codes: Option<Vec<ProviderErrorCode>>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ReasoningContentInHistory {
    AllAssistantTurns,
    ToolCallTurns,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReasoningAsThinking {
    /// Reasoning effort name to the value the Provider takes.
    pub(crate) efforts: HashMap<String, String>,
    pub(crate) upstream_models_without_effort: Option<Vec<String>>,
}

/// A Provider error code: a number or a name.
#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub(crate) enum ProviderErrorCode {
    Number(f64),
    Name(String),
}

#[derive(Debug)]
pub(crate) struct SnapshotUpstreamModel {
    pub(crate) id: String,
    pub(crate) provider: Arc<SnapshotProvider>,
    pub(crate) upstream_model_id: String,
    pub(crate) kind: String,
    pub(crate) protocols: Vec<String>,
    pub(crate) capabilities: Vec<String>,
    pub(crate) context_size: Option<f64>,
    pub(crate) max_output_tokens: Option<f64>,
    pub(crate) prices: UpstreamModelPrices,
    pub(crate) service_tiers: Vec<String>,
    /// Service tier to its `TierPrices`, as stored.
    pub(crate) tier_prices: Map<String, Value>,
    /// `UpstreamModelUnitPrices`, passed through to the Usage Log as stored.
    pub(crate) unit_prices: Value,
    /// Enabled Pricing Windows, in the order Nest finds the applying one.
    pub(crate) pricing_windows: Vec<SnapshotPricingWindow>,
    pub(crate) plan_coverage: Option<Vec<String>>,
    pub(crate) is_enabled: bool,
}

/// A Pricing Window attached to an Upstream Model; `validFrom` and
/// `validUntil` are wall-clock times in `time_zone`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotPricingWindow {
    pub(crate) name: String,
    pub(crate) time_zone: String,
    pub(crate) ranges: Vec<PricingWindowRange>,
    pub(crate) is_enabled: bool,
    pub(crate) valid_from: Option<String>,
    pub(crate) valid_until: Option<String>,
    pub(crate) window_prices: UpstreamModelPrices,
}

/// `PricingWindowRange` (`src/db/schemas/upstream.ts`): ISO weekdays and
/// `HH:MM` times; an end before the start runs past midnight.
#[derive(Debug, Deserialize)]
pub(crate) struct PricingWindowRange {
    pub(crate) weekdays: Vec<u8>,
    pub(crate) start: String,
    pub(crate) end: String,
}

/// `UpstreamModelPrices` (`src/usage/models/usage-job.ts`), USD per million
/// tokens.
#[derive(Clone, Copy, Debug, Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpstreamModelPrices {
    pub(crate) input_price: Option<f64>,
    pub(crate) output_price: Option<f64>,
    pub(crate) cache_read_price: Option<f64>,
    pub(crate) cache_write_price: Option<f64>,
}

#[derive(Debug)]
pub(crate) struct SnapshotModel {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) kind: String,
    pub(crate) is_enabled: bool,
    /// `ParameterPolicy` (`src/db/schemas/routing.ts`), as stored.
    pub(crate) parameter_policy: Value,
    pub(crate) has_automatic_cache_breakpoints: bool,
    pub(crate) group_ids: Vec<String>,
    pub(crate) group_slugs: Vec<String>,
    /// In priority order, then creation: the order Fallback tries them in.
    pub(crate) routes: Vec<SnapshotRoute>,
}

#[derive(Debug)]
pub(crate) struct SnapshotRoute {
    pub(crate) id: String,
    pub(crate) is_enabled: bool,
    pub(crate) parameter_policy_override: Option<Value>,
    pub(crate) connect_timeout_ms: Option<u64>,
    pub(crate) first_token_timeout_ms: Option<u64>,
    pub(crate) total_timeout_ms: Option<u64>,
    pub(crate) upstream_model: Arc<SnapshotUpstreamModel>,
}

impl SnapshotProvider {
    /// `validQuirksOf`: the quirks, or the error that makes them unusable.
    pub(crate) fn valid_quirks(&self) -> Result<&StoredProviderQuirks, &str> {
        self.quirks.as_ref().map_err(String::as_str)
    }
}

impl SnapshotUpstreamModel {
    /// `isUpstreamModelUsable`.
    pub(crate) fn is_usable(&self) -> bool {
        self.is_enabled && self.provider.is_usable
    }

    /// `isUpstreamModelReachableDirectly`.
    pub(crate) fn is_reachable_directly(&self) -> bool {
        self.is_usable()
            && self
                .provider
                .provider_accounts
                .iter()
                .any(|account| account.is_enabled)
    }
}

/// The blob's `snapshot` object, normalized as the queue worker writes it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SerializedSnapshot {
    api_keys: Vec<SnapshotApiKey>,
    providers: Vec<SerializedProvider>,
    upstream_models: Vec<SerializedUpstreamModel>,
    models: Vec<SerializedModel>,
    captures_prompts: bool,
    allows_private_upstreams: bool,
    affinity_idle_minutes: u64,
    affinity_grace_seconds: u64,
    response_cache_ttl_seconds: u64,
    concurrency_wait_seconds: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SerializedProvider {
    id: String,
    slug: String,
    name: String,
    endpoints: Vec<SnapshotEndpoint>,
    auth_style: AuthStyle,
    quirks: SerializedQuirks,
    service_tier_values: HashMap<String, String>,
    is_usable: bool,
    provider_accounts: Vec<SnapshotProviderAccount>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SerializedQuirks {
    is_valid: bool,
    quirks: Option<StoredProviderQuirks>,
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SerializedUpstreamModel {
    id: String,
    provider_id: String,
    upstream_model_id: String,
    kind: String,
    protocols: Vec<String>,
    capabilities: Vec<String>,
    context_size: Option<f64>,
    max_output_tokens: Option<f64>,
    #[serde(flatten)]
    prices: UpstreamModelPrices,
    service_tiers: Vec<String>,
    tier_prices: Map<String, Value>,
    unit_prices: Value,
    pricing_windows: Vec<SnapshotPricingWindow>,
    plan_coverage: Option<Vec<String>>,
    is_enabled: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SerializedModel {
    id: String,
    name: String,
    kind: String,
    is_enabled: bool,
    parameter_policy: Value,
    has_automatic_cache_breakpoints: bool,
    group_ids: Vec<String>,
    group_slugs: Vec<String>,
    routes: Vec<SerializedRoute>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SerializedRoute {
    id: String,
    is_enabled: bool,
    parameter_policy_override: Option<Value>,
    connect_timeout_ms: Option<u64>,
    first_token_timeout_ms: Option<u64>,
    total_timeout_ms: Option<u64>,
    upstream_model_id: String,
}

impl TryFrom<SerializedSnapshot> for Snapshot {
    type Error = SnapshotShapeError;

    fn try_from(serialized: SerializedSnapshot) -> Result<Self, Self::Error> {
        let providers: HashMap<String, Arc<SnapshotProvider>> = serialized
            .providers
            .into_iter()
            .map(|provider| (provider.id.clone(), Arc::new(provider.into())))
            .collect();

        let mut upstream_models_by_id = HashMap::new();
        let mut upstream_models_by_provider_slug: HashMap<String, HashMap<String, _>> =
            HashMap::new();
        for upstream_model in serialized.upstream_models {
            let Some(provider) = providers.get(&upstream_model.provider_id) else {
                return Err(SnapshotShapeError::UnknownProvider {
                    upstream_model: upstream_model.id,
                    provider: upstream_model.provider_id,
                });
            };
            let linked = Arc::new(upstream_model.linked_to(Arc::clone(provider)));
            upstream_models_by_provider_slug
                .entry(provider.slug.clone())
                .or_default()
                .insert(linked.upstream_model_id.clone(), Arc::clone(&linked));
            upstream_models_by_id.insert(linked.id.clone(), linked);
        }

        let mut models_by_name = HashMap::new();
        for model in serialized.models {
            let linked = model.linked_to(&upstream_models_by_id)?;
            models_by_name.insert(linked.name.clone(), linked);
        }

        Ok(Self {
            api_keys_by_key_id: serialized
                .api_keys
                .into_iter()
                .map(|api_key| (api_key.key_id.clone(), api_key))
                .collect(),
            models_by_name,
            upstream_models_by_provider_slug,
            captures_prompts: serialized.captures_prompts,
            allows_private_upstreams: serialized.allows_private_upstreams,
            affinity_idle_minutes: serialized.affinity_idle_minutes,
            affinity_grace_seconds: serialized.affinity_grace_seconds,
            response_cache_ttl_seconds: serialized.response_cache_ttl_seconds,
            concurrency_wait_seconds: serialized.concurrency_wait_seconds,
            upstream_models_by_id,
        })
    }
}

impl From<SerializedProvider> for SnapshotProvider {
    fn from(provider: SerializedProvider) -> Self {
        let quirks = match provider.quirks {
            SerializedQuirks {
                is_valid: true,
                quirks,
                ..
            } => Ok(quirks.unwrap_or_default()),
            SerializedQuirks { error, .. } => {
                Err(error.unwrap_or_else(|| "The stored quirks are invalid".to_owned()))
            }
        };
        Self {
            slug: provider.slug,
            name: provider.name,
            endpoints: provider.endpoints,
            auth_style: provider.auth_style,
            quirks,
            service_tier_values: provider.service_tier_values,
            is_usable: provider.is_usable,
            provider_accounts: provider.provider_accounts,
        }
    }
}

impl SerializedUpstreamModel {
    fn linked_to(self, provider: Arc<SnapshotProvider>) -> SnapshotUpstreamModel {
        SnapshotUpstreamModel {
            id: self.id,
            provider,
            upstream_model_id: self.upstream_model_id,
            kind: self.kind,
            protocols: self.protocols,
            capabilities: self.capabilities,
            context_size: self.context_size,
            max_output_tokens: self.max_output_tokens,
            prices: self.prices,
            service_tiers: self.service_tiers,
            tier_prices: self.tier_prices,
            unit_prices: self.unit_prices,
            pricing_windows: self.pricing_windows,
            plan_coverage: self.plan_coverage,
            is_enabled: self.is_enabled,
        }
    }
}

impl SerializedModel {
    fn linked_to(
        self,
        upstream_models_by_id: &HashMap<String, Arc<SnapshotUpstreamModel>>,
    ) -> Result<SnapshotModel, SnapshotShapeError> {
        let mut routes = Vec::with_capacity(self.routes.len());
        for route in self.routes {
            let Some(upstream_model) = upstream_models_by_id.get(&route.upstream_model_id) else {
                return Err(SnapshotShapeError::UnknownUpstreamModel {
                    model: self.name,
                    upstream_model: route.upstream_model_id,
                });
            };
            routes.push(SnapshotRoute {
                id: route.id,
                is_enabled: route.is_enabled,
                parameter_policy_override: route.parameter_policy_override,
                connect_timeout_ms: route.connect_timeout_ms,
                first_token_timeout_ms: route.first_token_timeout_ms,
                total_timeout_ms: route.total_timeout_ms,
                upstream_model: Arc::clone(upstream_model),
            });
        }
        Ok(SnapshotModel {
            id: self.id,
            name: self.name,
            kind: self.kind,
            is_enabled: self.is_enabled,
            parameter_policy: self.parameter_policy,
            has_automatic_cache_breakpoints: self.has_automatic_cache_breakpoints,
            group_ids: self.group_ids,
            group_slugs: self.group_slugs,
            routes,
        })
    }
}
