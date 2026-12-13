use std::collections::HashMap;
use std::sync::Arc;

use crate::api_keys::models::api_key::{ApiKeyPrincipal, may_use_model, may_use_upstream_models};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::route_selection::AttemptPath;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotModel, SnapshotUpstreamModel};

const GROUP_SEPARATOR: char = '/';
const DIRECT_UPSTREAM_PREFIX: &str = "upstream/";

#[derive(Debug)]
pub(crate) struct Destination<'s> {
    pub(crate) model: Option<&'s SnapshotModel>,
    pub(crate) persona: &'s [String],
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) paths: Vec<AttemptPath<'s>>,
}

pub(crate) enum ClientModelTarget<'s> {
    Model(&'s SnapshotModel),
    UpstreamModel(Arc<SnapshotUpstreamModel>),
}

pub(crate) fn client_model_target_of<'s>(
    snapshot: &'s Snapshot,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<ClientModelTarget<'s>, GatewayError> {
    let owners_models = snapshot.models_owned_by(&principal.user_id);
    let is_owners_model_name = owners_models.is_some_and(|models| models.contains_key(name));
    if !is_owners_model_name && name.starts_with(DIRECT_UPSTREAM_PREFIX) {
        return direct_upstream_model(snapshot, name, principal)
            .map(ClientModelTarget::UpstreamModel);
    }
    usable_model(owners_models, name, principal).map(ClientModelTarget::Model)
}

fn direct_upstream_model(
    snapshot: &Snapshot,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<Arc<SnapshotUpstreamModel>, GatewayError> {
    let owner_user_id = principal.user_id.as_str();
    let provider_path = &name[DIRECT_UPSTREAM_PREFIX.len()..];
    let found = provider_path
        .split_once(GROUP_SEPARATOR)
        .and_then(|(provider_slug, upstream_model_name)| {
            let provider = snapshot.visible_provider_by_slug(provider_slug, owner_user_id)?;
            snapshot.visible_upstream_model_of_provider(
                &provider.id,
                upstream_model_name,
                owner_user_id,
            )
        })
        .filter(|upstream_model| {
            may_use_upstream_models(principal)
                && upstream_model.is_reachable_directly(owner_user_id)
        });
    found.cloned().ok_or_else(|| model_not_found(name))
}

fn usable_model<'s>(
    owners_models: Option<&'s HashMap<String, SnapshotModel>>,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<&'s SnapshotModel, GatewayError> {
    let model = owners_models
        .and_then(|models| find_model_by_client_name(models, name))
        .filter(|model| model.is_enabled)
        .ok_or_else(|| model_not_found(name))?;
    if !may_use_model(principal, model) {
        return Err(GatewayError::client(
            GatewayErrorCode::ModelNotAllowed,
            format!("This API Key may not use the Model \"{name}\""),
        ));
    }
    Ok(model)
}

fn find_model_by_client_name<'s>(
    owners_models: &'s HashMap<String, SnapshotModel>,
    name: &str,
) -> Option<&'s SnapshotModel> {
    if let Some(exact_match) = owners_models.get(name) {
        return Some(exact_match);
    }
    let (group_slug, model_name) = name.split_once(GROUP_SEPARATOR)?;
    owners_models
        .get(model_name)
        .filter(|model| model.group_slugs.iter().any(|slug| slug == group_slug))
}

fn model_not_found(name: &str) -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::ModelNotFound,
        format!("The Model \"{name}\" does not exist"),
    )
}

pub(crate) fn assert_kind_served_here(
    named: &str,
    its_kind: &str,
    endpoint_kind: &str,
) -> Result<(), GatewayError> {
    if its_kind == endpoint_kind {
        return Ok(());
    }
    Err(GatewayError::client(
        GatewayErrorCode::InvalidRequest,
        format!(
            "The {named} has the Kind {its_kind}, but this endpoint serves the Kind {endpoint_kind}"
        ),
    ))
}
