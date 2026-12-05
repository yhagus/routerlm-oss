//! The chat engine's environment, parsed once at startup. Mirrors the
//! fields it shares with `src/config/schemas/env.schema.ts` and
//! `trustProxyOf` in `src/configure-app.ts`, so one `.env` configures both.

use std::fmt;
use std::net::IpAddr;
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
    pub(crate) encryption_key: EncryptionKey,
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
pub(crate) struct EncryptionKey([u8; ENCRYPTION_KEY_BYTES]);

impl EncryptionKey {
    pub(crate) fn as_bytes(&self) -> &[u8; ENCRYPTION_KEY_BYTES] {
        &self.0
    }
}

impl fmt::Debug for EncryptionKey {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("EncryptionKey(<redacted>)")
    }
}

/// Which proxies may set the client IP through `X-Forwarded-For` (ADR 0032),
/// read like Nest's `trustProxyOf` and compiled like `@fastify/proxy-addr`,
/// which Nest's HTTP adapter hands the value to.
#[derive(Debug)]
pub(crate) enum TrustProxy {
    /// Unset or `false`: the socket address is the client.
    Disabled,
    /// `true`: every proxy is trusted.
    All,
    /// A comma-separated list of addresses, CIDRs, `address/netmask` pairs
    /// and the names `loopback`, `linklocal` and `uniquelocal`.
    Only(Vec<TrustedSubnet>),
}

/// One trusted address range: an address and its prefix length.
#[derive(Clone, Copy, Debug)]
pub(crate) struct TrustedSubnet {
    pub(crate) address: IpAddr,
    pub(crate) prefix_length: u8,
}

/// The ranges `@fastify/proxy-addr` puts behind its names.
const NAMED_RANGES: [(&str, &[&str]); 3] = [
    ("linklocal", &["169.254.0.0/16", "fe80::/10"]),
    ("loopback", &["127.0.0.1/8", "::1/128"]),
    (
        "uniquelocal",
        &["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"],
    ),
];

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
        let trust_proxy = trust_proxy_of(read("TRUST_PROXY"), &mut problems);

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

fn trust_proxy_of(value: Option<String>, problems: &mut Vec<String>) -> TrustProxy {
    let value = match value.as_deref() {
        None | Some("false") => return TrustProxy::Disabled,
        Some("true") => return TrustProxy::All,
        Some(value) => value,
    };
    let mut subnets = Vec::new();
    for entry in value.split(',').map(str::trim) {
        let notations = NAMED_RANGES
            .iter()
            .find(|(name, _)| *name == entry)
            .map_or_else(|| vec![entry], |(_, ranges)| ranges.to_vec());
        for notation in notations {
            match trusted_subnet_of(notation) {
                Ok(subnet) => subnets.push(subnet),
                Err(problem) => problems.push(format!("TRUST_PROXY: {problem}")),
            }
        }
    }
    TrustProxy::Only(subnets)
}

/// Parses one entry the way `parseipNotation` in `@fastify/proxy-addr` does.
fn trusted_subnet_of(notation: &str) -> Result<TrustedSubnet, String> {
    let (address_text, range_text) = match notation.rfind('/') {
        Some(position) => (&notation[..position], Some(&notation[position + 1..])),
        None => (notation, None),
    };
    let mut address: IpAddr = address_text
        .parse()
        .map_err(|_| format!("invalid IP address: {address_text}"))?;
    if range_text.is_none()
        && let IpAddr::V6(v6) = address
        && let Some(v4) = v6.to_ipv4_mapped()
    {
        address = IpAddr::V4(v4);
    }
    let max: u32 = if address.is_ipv6() { 128 } else { 32 };
    let range = match range_text {
        None => Some(max),
        Some(digits) if !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit()) => {
            digits.parse::<u32>().ok()
        }
        Some(netmask) => match (address, netmask.parse::<IpAddr>()) {
            (IpAddr::V4(_), Ok(IpAddr::V4(mask))) => prefix_length_of_netmask(u32::from(mask)),
            _ => None,
        },
    };
    match range {
        Some(range) if range > 0 && range <= max => Ok(TrustedSubnet {
            address,
            prefix_length: u8::try_from(range)
                .map_err(|_| format!("invalid range on address: {notation}"))?,
        }),
        _ => Err(format!("invalid range on address: {notation}")),
    }
}

/// The prefix length of a contiguous IPv4 netmask, as `ipaddr.js` computes it.
fn prefix_length_of_netmask(mask: u32) -> Option<u32> {
    let ones = mask.leading_ones();
    (mask.checked_shl(ones).unwrap_or(0) == 0).then_some(ones)
}
