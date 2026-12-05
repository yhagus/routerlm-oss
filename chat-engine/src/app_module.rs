//! The engine's routes and the state its handlers share, the counterpart of
//! `src/app.module.ts`.

use std::sync::Arc;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post};
use tokio_util::task::TaskTracker;

use crate::config::schemas::env_schema::TrustProxy;
use crate::health::health_controller;
use crate::inference::commands::handlers::run_inference_handler::InferenceProviders;
use crate::inference::inference_controller;
use crate::snapshot::providers::snapshot_service::SnapshotService;
use crate::usage::jobs::usage_producer::UsageProducer;

/// What every handler can reach. Providers live here as `Arc`s, so cloning
/// the state per request is cheap (ADR 0114: a provider is a struct in the
/// axum state).
#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) snapshot: Arc<SnapshotService>,
    pub(crate) inference: Arc<InferenceProviders>,
    pub(crate) usage: Arc<UsageProducer>,
    pub(crate) trust_proxy: Arc<TrustProxy>,
    /// Owns each chat request's task, so shutdown waits for it and its Usage Log.
    pub(crate) tasks: TaskTracker,
}

pub(crate) fn router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health_controller::health))
        .route(
            "/v1/chat/completions",
            post(inference_controller::create_chat_completion),
        )
        .route("/v1/messages", post(inference_controller::create_message))
        .route("/v1/responses", post(inference_controller::create_response))
        // The chat controller enforces Nest's own body limit and answers it.
        .layer(DefaultBodyLimit::disable())
        .with_state(state)
}
