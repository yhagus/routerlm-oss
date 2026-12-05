//! `GET /health`, the engine's counterpart of `src/health/health.controller.ts`:
//! ready once it holds a snapshot. Caddy and compose use it to decide whether
//! chat requests may reach this engine.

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
pub(crate) struct Health {
    status: HealthStatus,
}

pub(crate) async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    if state.snapshot.current().is_some() {
        (
            StatusCode::OK,
            Json(Health {
                status: HealthStatus::Ok,
            }),
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(Health {
                status: HealthStatus::NotReady,
            }),
        )
    }
}
