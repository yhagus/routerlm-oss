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

#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) snapshot: Arc<SnapshotService>,
    pub(crate) inference: Arc<InferenceProviders>,
    pub(crate) usage: Arc<UsageProducer>,
    pub(crate) trust_proxy: Arc<TrustProxy>,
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
        .layer(DefaultBodyLimit::disable())
        .with_state(state)
}
