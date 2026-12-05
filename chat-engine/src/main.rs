//! The experimental Rust chat engine (ADR 0114). Configured from the
//! environment; serves `GET /health` on `PORT` and loads the snapshot the
//! queue worker publishes to Redis.

mod app_module;
mod config;
mod health;
mod redis;
mod snapshot;

use std::io::IsTerminal as _;
use std::net::{Ipv6Addr, SocketAddr};
use std::process::ExitCode;
use std::sync::Arc;

use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;
use tracing_subscriber::EnvFilter;

use crate::app_module::{AppState, router};
use crate::config::schemas::env_schema::Env;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::snapshot::providers::snapshot_service::SnapshotService;

const DEFAULT_LOG_FILTER: &str = "info";

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new(DEFAULT_LOG_FILTER)),
        )
        .with_ansi(std::io::stdout().is_terminal())
        .init();

    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!("chat engine stopped: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let env = Env::from_process()?;
    tracing::warn!(
        "the Rust chat engine is experimental (EXPERIMENTAL_CHAT_ENGINE=rust); see ADR 0114"
    );

    let redis = Arc::new(RedisConnection::new(env.redis_url.as_str())?);
    let snapshot = Arc::new(SnapshotService::new(redis));

    let shutdown = CancellationToken::new();
    let tasks = TaskTracker::new();
    tasks.spawn({
        let snapshot = Arc::clone(&snapshot);
        let shutdown = shutdown.clone();
        let interval = env.snapshot_reload_interval;
        async move { snapshot.reload_on_interval(interval, shutdown).await }
    });
    tasks.spawn({
        let snapshot = Arc::clone(&snapshot);
        let shutdown = shutdown.clone();
        async move { snapshot.reload_on_announce(shutdown).await }
    });
    tasks.close();

    // `[::]` also accepts IPv4 on the hosts the engine runs on (Linux, macOS).
    let address = SocketAddr::from((Ipv6Addr::UNSPECIFIED, env.port));
    let listener = TcpListener::bind(address).await?;
    tracing::info!("listening on {address}");

    let served = axum::serve(listener, router(AppState { snapshot }))
        .with_graceful_shutdown({
            let shutdown = shutdown.clone();
            async move {
                termination_signal().await;
                shutdown.cancel();
            }
        })
        .await;
    shutdown.cancel();
    tasks.wait().await;
    Ok(served?)
}

/// Resolves on Ctrl-C, or on SIGTERM where there is one (`docker stop`).
async fn termination_signal() {
    let ctrl_c = async {
        if let Err(error) = tokio::signal::ctrl_c().await {
            tracing::warn!("cannot listen for Ctrl-C: {error}");
            std::future::pending::<()>().await;
        }
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(error) => {
                tracing::warn!("cannot listen for SIGTERM: {error}");
                std::future::pending::<()>().await;
            }
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {}
        () = terminate => {}
    }
    tracing::info!("shutting down");
}
