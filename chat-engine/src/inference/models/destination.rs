//! Where a request goes: the Model a client named, or an Upstream Model
//! reached directly, the counterpart of `src/inference/models/destination.ts`.

use std::sync::Arc;

use crate::api_keys::models::api_key::{ApiKeyPrincipal, may_use_model, may_use_upstream_models};
use crate::inference::models::gateway_error::{GatewayError, GatewayErrorCode};
use crate::inference::models::route_selection::AttemptPath;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotModel, SnapshotUpstreamModel};

const GROUP_SEPARATOR: char = '/';
/// `DIRECT_UPSTREAM_PREFIX`: `upstream/<provider slug>/<upstream model>` (ADR 0102).
const DIRECT_UPSTREAM_PREFIX: &str = "upstream/";

/// `FallbackDestination`: the paths Fallback tries, in order.
#[derive(Debug)]
pub(crate) struct Destination<'s> {
    pub(crate) model: Option<&'s SnapshotModel>,
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) paths: Vec<AttemptPath<'s>>,
}

/// `ClientModelTarget`.
pub(crate) enum ClientModelTarget<'s> {
    Model(&'s SnapshotModel),
    UpstreamModel(Arc<SnapshotUpstreamModel>),
}

/// `clientModelTargetOf`.
pub(crate) fn client_model_target_of<'s>(
    snapshot: &'s Snapshot,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<ClientModelTarget<'s>, GatewayError> {
    if !snapshot.models_by_name.contains_key(name) && name.starts_with(DIRECT_UPSTREAM_PREFIX) {
        return direct_upstream_model(snapshot, name, principal)
            .map(ClientModelTarget::UpstreamModel);
    }
    usable_model(snapshot, name, principal).map(ClientModelTarget::Model)
}

fn direct_upstream_model(
    snapshot: &Snapshot,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<Arc<SnapshotUpstreamModel>, GatewayError> {
    let provider_path = &name[DIRECT_UPSTREAM_PREFIX.len()..];
    let found = provider_path
        .split_once(GROUP_SEPARATOR)
        .and_then(|(provider_slug, upstream_model_name)| {
            snapshot
                .upstream_models_by_provider_slug
                .get(provider_slug)?
                .get(upstream_model_name)
        })
        .filter(|upstream_model| {
            may_use_upstream_models(principal) && upstream_model.is_reachable_directly()
        });
    found.cloned().ok_or_else(|| model_not_found(name))
}

fn usable_model<'s>(
    snapshot: &'s Snapshot,
    name: &str,
    principal: &ApiKeyPrincipal,
) -> Result<&'s SnapshotModel, GatewayError> {
    let model = find_model_by_client_name(snapshot, name)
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

/// A Model by its name, or by `<group slug>/<name>` for a Model in that
/// Model Group (ADR 0101).
fn find_model_by_client_name<'s>(snapshot: &'s Snapshot, name: &str) -> Option<&'s SnapshotModel> {
    if let Some(exact_match) = snapshot.models_by_name.get(name) {
        return Some(exact_match);
    }
    let (group_slug, model_name) = name.split_once(GROUP_SEPARATOR)?;
    snapshot
        .models_by_name
        .get(model_name)
        .filter(|model| model.group_slugs.iter().any(|slug| slug == group_slug))
}

fn model_not_found(name: &str) -> GatewayError {
    GatewayError::client(
        GatewayErrorCode::ModelNotFound,
        format!("The Model \"{name}\" does not exist"),
    )
}

/// `assertKindServedHere`.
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
