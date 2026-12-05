//! The private-upstream rule of ADR 0030 for upstream calls, the counterpart
//! of `src/libs/providers/outbound-fetch.ts` and the address checks of
//! `src/libs/schemas/provider-url.schema.ts`.
//!
//! Unless the Setting allows private upstreams, a call is refused when its URL
//! is not https or names a private host, and when its hostname resolves to a
//! loopback, private or link-local address. The resolver below is the one the
//! HTTP client connects through, so the address checked is the address
//! connected to: a hostname cannot answer a public address to the check and a
//! private one to the connection.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use thiserror::Error;
use url::{Host, Url};

/// `NON_PUBLIC_IPV4_RANGES`: first address and prefix length.
const NON_PUBLIC_IPV4_RANGES: [(Ipv4Addr, u32); 6] = [
    (Ipv4Addr::new(0, 0, 0, 0), 8),
    (Ipv4Addr::new(10, 0, 0, 0), 8),
    (Ipv4Addr::new(127, 0, 0, 0), 8),
    (Ipv4Addr::new(169, 254, 0, 0), 16),
    (Ipv4Addr::new(172, 16, 0, 0), 12),
    (Ipv4Addr::new(192, 168, 0, 0), 16),
];
const NOT_PUBLIC_HTTPS_REASON: &str = "the URL is not https or names a private host";
const RESOLVES_PRIVATE_REASON: &str = "it resolves to a loopback, private or link-local address";

/// `PrivateUpstreamError`: Nest's message, word for word, so the Attempt
/// failure reads the same on both engines.
#[derive(Debug, Error)]
#[error(
    "Refused to connect to {hostname}: {reason} (turn on Allow private upstreams in Settings to allow it)"
)]
pub(crate) struct PrivateUpstreamError {
    hostname: String,
    reason: &'static str,
}

/// `assertPublicUpstream`'s URL half: the URL is https and names no private
/// host. The hostname half happens in [`PublicAddressResolver`].
pub(crate) fn assert_public_https_url(url: &str) -> Result<(), PrivateUpstreamError> {
    let Ok(parsed) = Url::parse(url) else {
        return Err(PrivateUpstreamError {
            hostname: url.to_owned(),
            reason: NOT_PUBLIC_HTTPS_REASON,
        });
    };
    if parsed.scheme() == "https" && !has_private_host(&parsed) {
        return Ok(());
    }
    Err(PrivateUpstreamError {
        hostname: bare_hostname(&parsed),
        reason: NOT_PUBLIC_HTTPS_REASON,
    })
}

/// The refusal behind a failed send, when the resolver refused the hostname.
pub(crate) fn private_upstream_refusal_of<'e>(
    error: &'e (dyn std::error::Error + 'static),
) -> Option<&'e PrivateUpstreamError> {
    let mut current = Some(error);
    while let Some(error) = current {
        if let Some(refusal) = error.downcast_ref::<PrivateUpstreamError>() {
            return Some(refusal);
        }
        current = error.source();
    }
    None
}

/// Resolves a hostname and refuses it when any of its addresses is
/// loopback, private or link-local, as Nest's `lookup(hostname, { all: true })`.
pub(crate) struct PublicAddressResolver;

impl Resolve for PublicAddressResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let hostname = name.as_str().to_owned();
        Box::pin(async move {
            let addresses: Vec<SocketAddr> = tokio::net::lookup_host((hostname.as_str(), 0))
                .await?
                .collect();
            if addresses
                .iter()
                .any(|address| is_private_address(address.ip()))
            {
                return Err(Box::new(PrivateUpstreamError {
                    hostname,
                    reason: RESOLVES_PRIVATE_REASON,
                })
                    as Box<dyn std::error::Error + Send + Sync>);
            }
            let addresses: Addrs = Box::new(addresses.into_iter());
            Ok(addresses)
        })
    }
}

/// `isPrivateAddress`.
fn is_private_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => is_private_ipv4(address),
        IpAddr::V6(address) => is_private_ipv6(address),
    }
}

fn is_private_ipv4(address: Ipv4Addr) -> bool {
    let bits = address.to_bits();
    NON_PUBLIC_IPV4_RANGES.iter().any(|(first, prefix_length)| {
        let mask = u32::MAX << (32 - prefix_length);
        bits & mask == first.to_bits()
    })
}

/// `isPrivateIpv6`: unspecified, loopback, unique local (`fc00::/7`), link
/// local (`fe80::/10`), or an IPv4-mapped private address.
fn is_private_ipv6(address: Ipv6Addr) -> bool {
    let first_group = address.segments()[0];
    let is_unique_local = first_group & 0xfe00 == 0xfc00;
    let is_link_local = first_group & 0xffc0 == 0xfe80;
    address.is_unspecified()
        || address.is_loopback()
        || is_unique_local
        || is_link_local
        || address.to_ipv4_mapped().is_some_and(is_private_ipv4)
}

/// `hasPrivateHost`: `localhost`, a `.localhost` name, or a private address
/// literal.
fn has_private_host(url: &Url) -> bool {
    match url.host() {
        None => true,
        Some(Host::Domain(domain)) => {
            let domain = domain.to_ascii_lowercase();
            domain == "localhost" || domain.ends_with(".localhost")
        }
        Some(Host::Ipv4(address)) => is_private_ipv4(address),
        Some(Host::Ipv6(address)) => is_private_ipv6(address),
    }
}

/// `bareHostname`: the host without IPv6 brackets.
fn bare_hostname(url: &Url) -> String {
    match url.host() {
        Some(Host::Ipv6(address)) => address.to_string(),
        Some(host) => host.to_string(),
        None => String::new(),
    }
}
