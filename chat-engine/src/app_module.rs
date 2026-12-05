//! The engine's routes and the state its handlers share, the counterpart of
//! `src/app.module.ts`.

use std::sync::Arc;

use axum::Router;
use axum::routing::get;

use crate::health::health_controller;
use crate::snapshot::providers::snapshot_service::SnapshotService;

/// What every handler can reach. Providers live here as `Arc`s, so cloning
/// the state per request is cheap (ADR 0114: a provider is a struct in the
/// axum state).
#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) snapshot: Arc<SnapshotService>,
}

pub(crate) fn router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_controller::health))
        .with_state(state)
}
