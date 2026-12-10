use crate::snapshot::models::snapshot::{
    AllowedModels, KeyCustomer, SnapshotModel, SnapshotModelAllowance, SpendLimitMode,
};

#[derive(Clone, Debug)]
pub(crate) struct ApiKeyPrincipal {
    pub(crate) api_key_id: String,
    pub(crate) api_key_name: String,
    pub(crate) allowed_models: AllowedModels,
    pub(crate) has_direct_upstream_access: bool,
    pub(crate) customer: Option<KeyCustomer>,
    pub(crate) has_response_cache: bool,
    pub(crate) spend_limit: Option<f64>,
    pub(crate) spend_limit_mode: SpendLimitMode,
    pub(crate) request_rate: Option<u64>,
    pub(crate) concurrency_limit: Option<u64>,
    pub(crate) model_allowances: Vec<SnapshotModelAllowance>,
}

pub(crate) fn may_use_model(principal: &ApiKeyPrincipal, model: &SnapshotModel) -> bool {
    let is_within_ceiling = principal
        .customer
        .as_ref()
        .is_none_or(|customer| allows_model(&customer.integration_allowance, model));
    allows_model(&principal.allowed_models, model) && is_within_ceiling
}

pub(crate) fn may_use_upstream_models(principal: &ApiKeyPrincipal) -> bool {
    let integration_allows = principal
        .customer
        .as_ref()
        .is_none_or(|customer| customer.integration_has_direct_upstream_access);
    principal.has_direct_upstream_access && integration_allows
}

pub(crate) fn allowance_for_model<'a>(
    principal: &'a ApiKeyPrincipal,
    model_id: &str,
) -> Option<&'a SnapshotModelAllowance> {
    principal
        .model_allowances
        .iter()
        .find(|allowance| allowance.model_ids.iter().any(|id| id == model_id))
}

fn allows_model(allowance: &AllowedModels, model: &SnapshotModel) -> bool {
    let allows_every_model =
        allowance.allowed_model_ids.is_empty() && allowance.allowed_model_group_ids.is_empty();
    allows_every_model
        || allowance.allowed_model_ids.contains(&model.id)
        || model
            .group_ids
            .iter()
            .any(|group_id| allowance.allowed_model_group_ids.contains(group_id))
}
