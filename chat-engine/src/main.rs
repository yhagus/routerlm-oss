//! The experimental Rust chat engine (ADR 0114). Configured from the
//! environment; serves `GET /health` and `POST /v1/chat/completions` on
//! `PORT`, from the snapshot the queue worker publishes to Redis.
//!
//! `chat-engine healthcheck` probes a running engine instead, for images
//! that have no curl.

mod api_keys;
mod app_module;
mod chat_engine;
mod config;
mod error_captures;
mod health;
mod inference;
mod libs;
mod pricing_windows;
mod redis;
mod response_cache;
mod snapshot;
mod spend_limits;
mod upstream;
mod usage;

use std::io::IsTerminal as _;
use std::net::{Ipv6Addr, SocketAddr};
use std::process::ExitCode;
use std::sync::Arc;

use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;
use tracing_subscriber::EnvFilter;

use crate::app_module::{AppState, router};
use crate::chat_engine::providers::chat_engine_event_appender::ChatEngineEventAppender;
use crate::chat_engine::providers::chat_engine_internal_api::ChatEngineInternalApi;
use crate::config::schemas::env_schema::Env;
use crate::inference::commands::handlers::run_inference_handler::InferenceProviders;
use crate::inference::providers::affinity_store::AffinityStore;
use crate::inference::providers::attempt_runner::AttemptRunner;
use crate::inference::providers::caller_limits::CallerLimits;
use crate::inference::providers::concurrency_slots::ConcurrencySlots;
use crate::inference::providers::upstream_client::UpstreamClient;
use crate::libs::providers::redis_throttler_storage::RedisThrottlerStorage;
use crate::redis::providers::redis_connection::RedisConnection;
use crate::response_cache::providers::response_cache::ResponseCache;
use crate::response_cache::providers::response_cache_cipher::ResponseCacheCipher;
use crate::snapshot::providers::snapshot_service::SnapshotService;
use crate::spend_limits::providers::spend_limit_flags::SpendLimitFlags;
use crate::upstream::providers::cooldown_store::CooldownStore;
use crate::upstream::providers::provider_account_credentials::ProviderAccountCredentials;
use crate::upstream::providers::provider_key_cipher::ProviderKeyCipher;
use crate::usage::jobs::usage_producer::UsageProducer;

const DEFAULT_LOG_FILTER: &str = "info";
const HEALTHCHECK_COMMAND: &str = "healthcheck";

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some(HEALTHCHECK_COMMAND) {
        return health::healthcheck::run();
    }
    serve()
}

#[tokio::main]
async fn serve() -> ExitCode {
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

    // ring builds without a C toolchain or CMake, unlike aws-lc-rs.
    #[expect(
        deprecated,
        reason = "ring has no post-quantum key exchange; chosen for portable builds"
    )]
    let tls_provider = rustls::crypto::ring::default_provider();
    tls_provider
        .install_default()
        .map_err(|_already| "a TLS crypto provider was installed twice")?;

    let redis = Arc::new(RedisConnection::new(env.redis_url.as_str())?);
    let snapshot = Arc::new(SnapshotService::new(Arc::clone(&redis)));

    let shutdown = CancellationToken::new();
    let tasks = TaskTracker::new();
    let cipher = Arc::new(ProviderKeyCipher::new(&env.encryption_key));
    let internal_api = Arc::new(ChatEngineInternalApi::new(&env.internal_api_url)?);
    let slots = Arc::new(ConcurrencySlots::new(
        Arc::clone(&redis),
        Arc::clone(&snapshot),
        tasks.clone(),
    ));
    let usage = Arc::new(UsageProducer::new(
        Arc::new(ChatEngineEventAppender::new(Arc::clone(&redis))),
        tasks.clone(),
    ));
    let cooldowns = Arc::new(CooldownStore::new(Arc::clone(&redis)));
    let state = AppState {
        snapshot: Arc::clone(&snapshot),
        inference: Arc::new(InferenceProviders {
            attempts: AttemptRunner::new(
                Arc::new(ProviderAccountCredentials::new(
                    cipher,
                    Arc::clone(&internal_api),
                )),
                Arc::clone(&slots),
                cooldowns,
                Arc::new(AffinityStore::new(
                    Arc::clone(&redis),
                    Arc::clone(&snapshot),
                    tasks.clone(),
                )),
                Arc::clone(&snapshot),
                Arc::clone(&usage),
            ),
            upstream: UpstreamClient::new()?,
            caller_limits: CallerLimits::new(
                SpendLimitFlags::new(Arc::clone(&redis), internal_api),
                RedisThrottlerStorage::new(Arc::clone(&redis)),
                Arc::clone(&slots),
            ),
            response_cache: ResponseCache::new(
                Arc::clone(&redis),
                ResponseCacheCipher::new(&env.encryption_key),
            ),
        }),
        usage,
        trust_proxy: Arc::new(env.trust_proxy),
        tasks: tasks.clone(),
    };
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
    tasks.spawn({
        let shutdown = shutdown.clone();
        async move { slots.hear_freed_slots(shutdown).await }
    });
    tasks.close();

    // `[::]` also accepts IPv4 on the hosts the engine runs on (Linux, macOS).
    let address = SocketAddr::from((Ipv6Addr::UNSPECIFIED, env.port));
    let listener = TcpListener::bind(address).await?;
    tracing::info!("listening on {address}");

    let app = router(state).into_make_service_with_connect_info::<SocketAddr>();
    let served = axum::serve(listener, app)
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
