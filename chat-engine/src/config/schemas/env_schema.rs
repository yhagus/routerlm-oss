//! The chat engine's environment, parsed once at startup. Mirrors the
//! fields it shares with `src/config/schemas/env.schema.ts` and
//! `trustProxyOf` in `src/configure-app.ts`, so one `.env` configures both.

use std::fmt;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use thiserror::Error;
use url::Url;

const ENCRYPTION_KEY_BYTES: usize = 32;
const ENCRYPTION_KEY_HELP: &str = "ENCRYPTION_KEY must be 32 random bytes in base64; generate one with `openssl rand -base64 32` (see .env.example)";
const REDIS_URL_HELP: &str = "REDIS_URL is not set or not a URL; see .env.example";
const INTERNAL_API_URL_HELP: &str = "CHAT_ENGINE_INTERNAL_API_URL is not set or not a URL; it is the base URL of the inference role (see .env.example)";

const DEFAULT_PORT: u16 = 3100;
const DEFAULT_SNAPSHOT_RELOAD_INTERVAL_MS: u64 = 30_000;

/// Every problem found in the environment, reported together so an operator
/// fixes them in one pass.
#[derive(Debug, Error)]
#[error("invalid environment:\n  - {}", .problems.join("\n  - "))]
pub(crate) struct EnvError {
    problems: Vec<String>,
}

pub(crate) struct Env {
    pub(crate) redis_url: Url,
    #[expect(
        dead_code,
        reason = "read by Provider Account key decryption in a later ticket"
    )]
    pub(crate) encryption_key: EncryptionKey,
    #[expect(dead_code, reason = "read by client IP resolution in a later ticket")]
    pub(crate) trust_proxy: TrustProxy,
    #[expect(
        dead_code,
        reason = "read by the internal API client in a later ticket"
    )]
    pub(crate) internal_api_url: Url,
    pub(crate) port: u16,
    pub(crate) snapshot_reload_interval: Duration,
}

/// The AES-256-GCM key Provider Account API keys are encrypted with. Its
/// `Debug` output never shows the bytes.
pub(crate) struct EncryptionKey(
    #[expect(dead_code, reason = "read by key decryption in a later ticket")]
    [u8; ENCRYPTION_KEY_BYTES],
);

impl fmt::Debug for EncryptionKey {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("EncryptionKey(<redacted>)")
    }
}

/// Which proxies may set the client IP through `X-Forwarded-For` (ADR 0032),
/// read like Nest's `trustProxyOf`.
#[derive(Debug)]
pub(crate) enum TrustProxy {
    /// Unset or `false`: the socket address is the client.
    Disabled,
    /// `true`: every proxy is trusted.
    All,
    /// Any other value, kept as written (Nest hands it to its HTTP adapter
    /// unchanged); the client IP ticket parses it.
    Only(#[expect(dead_code, reason = "read by client IP resolution in a later ticket")] String),
}

impl Env {
    /// Reads the process environment. An empty value counts as unset, as it
    /// does for Nest's optional settings.
    pub(crate) fn from_process() -> Result<Self, EnvError> {
        let read = |name: &str| std::env::var(name).ok().filter(|value| !value.is_empty());
        let mut problems = Vec::new();

        let redis_url = parse_url(read("REDIS_URL"), REDIS_URL_HELP, &mut problems);
        let encryption_key = parse_encryption_key(read("ENCRYPTION_KEY"), &mut problems);
        let internal_api_url = parse_url(
            read("CHAT_ENGINE_INTERNAL_API_URL"),
            INTERNAL_API_URL_HELP,
            &mut problems,
        );
        let port = parse_port(read("PORT"), &mut problems);
        let snapshot_reload_interval =
            parse_reload_interval(read("SNAPSHOT_RELOAD_INTERVAL_MS"), &mut problems);
        let trust_proxy = trust_proxy_of(read("TRUST_PROXY"));

        match (
            redis_url,
            encryption_key,
            internal_api_url,
            port,
            snapshot_reload_interval,
        ) {
            (
                Some(redis_url),
                Some(encryption_key),
                Some(internal_api_url),
                Some(port),
                Some(snapshot_reload_interval),
            ) if problems.is_empty() => Ok(Self {
                redis_url,
                encryption_key,
                trust_proxy,
                internal_api_url,
                port,
                snapshot_reload_interval,
            }),
            _ => Err(EnvError { problems }),
        }
    }
}

fn parse_url(value: Option<String>, help: &str, problems: &mut Vec<String>) -> Option<Url> {
    let parsed = value.and_then(|value| Url::parse(&value).ok());
    if parsed.is_none() {
        problems.push(help.to_owned());
    }
    parsed
}

fn parse_encryption_key(
    value: Option<String>,
    problems: &mut Vec<String>,
) -> Option<EncryptionKey> {
    let key = value
        .and_then(|value| BASE64.decode(value).ok())
        .and_then(|bytes| <[u8; ENCRYPTION_KEY_BYTES]>::try_from(bytes).ok())
        .map(EncryptionKey);
    if key.is_none() {
        problems.push(ENCRYPTION_KEY_HELP.to_owned());
    }
    key
}

fn parse_port(value: Option<String>, problems: &mut Vec<String>) -> Option<u16> {
    let Some(value) = value else {
        return Some(DEFAULT_PORT);
    };
    match value.parse::<u16>() {
        Ok(port) if port > 0 => Some(port),
        _ => {
            problems.push(format!(
                "PORT must be a port number from 1 to 65535, got {value:?}"
            ));
            None
        }
    }
}

fn parse_reload_interval(value: Option<String>, problems: &mut Vec<String>) -> Option<Duration> {
    let Some(value) = value else {
        return Some(Duration::from_millis(DEFAULT_SNAPSHOT_RELOAD_INTERVAL_MS));
    };
    match value.parse::<u64>() {
        Ok(milliseconds) if milliseconds > 0 => Some(Duration::from_millis(milliseconds)),
        _ => {
            problems.push(format!(
                "SNAPSHOT_RELOAD_INTERVAL_MS must be a positive whole number of milliseconds, got {value:?}"
            ));
            None
        }
    }
}

fn trust_proxy_of(value: Option<String>) -> TrustProxy {
    match value {
        None => TrustProxy::Disabled,
        Some(value) if value == "false" => TrustProxy::Disabled,
        Some(value) if value == "true" => TrustProxy::All,
        Some(value) => TrustProxy::Only(value),
    }
}
