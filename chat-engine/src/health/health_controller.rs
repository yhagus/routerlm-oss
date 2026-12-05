//! `GET /health`, the engine's counterpart of `src/health/health.controller.ts`:
//! ready once it holds a snapshot. Caddy and compose use it to decide whether
//! chat requests may reach this engine; tests read `publishedAt` to know which
//! snapshot it holds.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;

use crate::app_module::AppState;

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
enum HealthStatus {
    Ok,
    NotReady,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Health {
    status: HealthStatus,
    /// When the queue worker published the snapshot held, once there is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    published_at: Option<String>,
}

pub(crate) async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    match state.snapshot.current() {
        Some(held) => (
            StatusCode::OK,
            Json(Health {
                status: HealthStatus::Ok,
                published_at: Some(held.published_at.clone()),
            }),
        ),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(Health {
                status: HealthStatus::NotReady,
                published_at: None,
            }),
        ),
    }
}
