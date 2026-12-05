//! The caller an accepted API Key stands for, the counterpart of
//! `ApiKeyPrincipal` and its allowance checks in `src/api-keys/models/api-key.ts`.

use crate::snapshot::models::snapshot::{KeyCustomer, ModelAllowance, SnapshotModel};

#[derive(Clone, Debug)]
pub(crate) struct ApiKeyPrincipal {
    pub(crate) api_key_id: String,
    pub(crate) api_key_name: String,
    pub(crate) allowance: ModelAllowance,
    pub(crate) has_direct_upstream_access: bool,
    pub(crate) customer: Option<KeyCustomer>,
    pub(crate) has_response_cache: bool,
    pub(crate) spend_limit: Option<f64>,
    pub(crate) request_rate: Option<u64>,
    pub(crate) concurrency_limit: Option<u64>,
}

/// `mayUseModel`: the key's own allowance and its Integration's ceiling both
/// allow the Model, by id or through one of its Model Groups.
pub(crate) fn may_use_model(principal: &ApiKeyPrincipal, model: &SnapshotModel) -> bool {
    let is_within_ceiling = principal
        .customer
        .as_ref()
        .is_none_or(|customer| allows_model(&customer.integration_allowance, model));
    allows_model(&principal.allowance, model) && is_within_ceiling
}

/// `mayUseUpstreamModels`: Direct Upstream Access, granted to the key and not
/// withheld by its Integration.
pub(crate) fn may_use_upstream_models(principal: &ApiKeyPrincipal) -> bool {
    let integration_allows = principal
        .customer
        .as_ref()
        .is_none_or(|customer| customer.integration_has_direct_upstream_access);
    principal.has_direct_upstream_access && integration_allows
}

/// `allowsModel` (`src/libs/models/allowed-models.ts`): an empty allowance
/// allows every Model.
fn allows_model(allowance: &ModelAllowance, model: &SnapshotModel) -> bool {
    let allows_every_model =
        allowance.allowed_model_ids.is_empty() && allowance.allowed_model_group_ids.is_empty();
    allows_every_model
        || allowance.allowed_model_ids.contains(&model.id)
        || model
            .group_ids
            .iter()
            .any(|group_id| allowance.allowed_model_group_ids.contains(group_id))
}
