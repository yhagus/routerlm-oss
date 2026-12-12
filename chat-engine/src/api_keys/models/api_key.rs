use crate::snapshot::models::snapshot::{
    AllowedModels, KeyCustomer, SnapshotModel, SnapshotModelAllowance, SpendLimitMode,
};

#[derive(Clone, Debug)]
pub(crate) struct ApiKeyPrincipal {
    pub(crate) api_key_id: String,
    pub(crate) api_key_name: String,
    pub(crate) allowed_models: AllowedModels,
    pub(crate) user_id: String,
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

pub(crate) fn allowances_for_model<'a>(
    principal: &'a ApiKeyPrincipal,
    model: &SnapshotModel,
) -> Vec<&'a SnapshotModelAllowance> {
    let mut matches: Vec<AllowanceMatch<'a>> = principal
        .model_allowances
        .iter()
        .enumerate()
        .filter_map(|(creation_rank, allowance)| match_of(allowance, model, creation_rank))
        .collect();
    matches.sort_by_key(AllowanceMatch::specificity);
    matches.into_iter().map(|found| found.allowance).collect()
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Hold {
    Direct,
    ThroughModelGroup,
}

struct AllowanceMatch<'a> {
    allowance: &'a SnapshotModelAllowance,
    hold: Hold,
    covered_entries: usize,
    creation_rank: usize,
}

impl AllowanceMatch<'_> {
    fn specificity(&self) -> (Hold, usize, bool, Option<i64>, usize) {
        let priority = self.allowance.priority;
        (
            self.hold,
            self.covered_entries,
            priority.is_none(),
            priority,
            self.creation_rank,
        )
    }
}

fn match_of<'a>(
    allowance: &'a SnapshotModelAllowance,
    model: &SnapshotModel,
    creation_rank: usize,
) -> Option<AllowanceMatch<'a>> {
    if allowance.model_ids.contains(&model.id) {
        return Some(AllowanceMatch {
            allowance,
            hold: Hold::Direct,
            covered_entries: allowance.model_ids.len(),
            creation_rank,
        });
    }
    let shares_group = allowance
        .model_group_ids
        .iter()
        .any(|group_id| model.group_ids.contains(group_id));
    shares_group.then_some(AllowanceMatch {
        allowance,
        hold: Hold::ThroughModelGroup,
        covered_entries: allowance.model_group_ids.len(),
        creation_rank,
    })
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
