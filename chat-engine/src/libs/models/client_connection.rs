//! Who sent a request, the counterpart of `src/libs/models/client-connection.ts`:
//! its User-Agent, its IP resolved through `TRUST_PROXY` exactly as Nest's
//! HTTP adapter resolves `request.ip` (`@fastify/proxy-addr`, ADR 0032), and
//! the size it declared.

use std::net::{IpAddr, SocketAddr};

use axum::http::HeaderMap;
use axum::http::header::{CONTENT_LENGTH, USER_AGENT};

use crate::config::schemas::env_schema::{TrustProxy, TrustedSubnet};

/// The longest User-Agent a Usage Log keeps, in UTF-16 code units
/// (`USER_AGENT_MAX_LENGTH` in `src/db/schemas/records.ts`).
const USER_AGENT_MAX_LENGTH: usize = 512;

const FORWARDED_FOR: &str = "x-forwarded-for";

/// `RequestSender`: what a Usage Log records about the client.
#[derive(Clone, Debug)]
pub(crate) struct RequestSender {
    pub(crate) user_agent: Option<String>,
    pub(crate) client_ip: Option<String>,
}

pub(crate) fn request_sender_of(
    headers: &HeaderMap,
    socket: SocketAddr,
    trust_proxy: &TrustProxy,
) -> RequestSender {
    let user_agent = headers.get(USER_AGENT).map(|value| {
        truncated_to_utf16_units(
            &String::from_utf8_lossy(value.as_bytes()),
            USER_AGENT_MAX_LENGTH,
        )
    });
    RequestSender {
        user_agent,
        client_ip: Some(client_ip_of(headers, socket.ip(), trust_proxy)),
    }
}

/// `requestBytesOf`: the declared `Content-Length`, or 0.
pub(crate) fn request_bytes_of(headers: &HeaderMap) -> u64 {
    headers
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u64>().ok())
        .unwrap_or(0)
}

/// `String.prototype.slice(0, length)` on UTF-16 code units, without splitting
/// a surrogate pair (a Rust string cannot hold half of one).
fn truncated_to_utf16_units(text: &str, length: usize) -> String {
    let mut units = 0;
    let mut kept = String::new();
    for character in text.chars() {
        units += character.len_utf16();
        if units > length {
            break;
        }
        kept.push(character);
    }
    kept
}

/// `proxyaddr(request, trust)`: walks from the socket's peer back through
/// `X-Forwarded-For` while each hop is trusted, and returns the last address
/// reached. Without `TRUST_PROXY` it is the socket's peer.
fn client_ip_of(headers: &HeaderMap, socket_ip: IpAddr, trust_proxy: &TrustProxy) -> String {
    let socket_address = socket_ip.to_string();
    if matches!(trust_proxy, TrustProxy::Disabled) {
        return socket_address;
    }
    let forwarded_for: Vec<String> = headers
        .get_all(FORWARDED_FOR)
        .iter()
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned())
        .collect();
    let mut addresses = vec![socket_address];
    addresses.extend(forwarded_addresses_of(&forwarded_for.join(", ")));
    let last = addresses.len() - 1;
    for (index, address) in addresses.iter().enumerate() {
        if index == last || !is_trusted(address, trust_proxy) {
            return address.clone();
        }
    }
    addresses[last].clone()
}

/// The entries of an `X-Forwarded-For` header, closest proxy first, as
/// `@fastify/forwarded` splits them.
fn forwarded_addresses_of(header: &str) -> Vec<String> {
    header
        .rsplit(',')
        .map(|entry| entry.trim_matches([' ', '\t']))
        .filter(|entry| !entry.is_empty())
        .map(str::to_owned)
        .collect()
}

fn is_trusted(address: &str, trust_proxy: &TrustProxy) -> bool {
    match trust_proxy {
        TrustProxy::Disabled => false,
        TrustProxy::All => true,
        TrustProxy::Only(subnets) => match address.parse::<IpAddr>() {
            Ok(address) => subnets.iter().any(|subnet| contains(subnet, address)),
            Err(_) => false,
        },
    }
}

/// Whether `address` is in `subnet`, comparing IPv4-mapped IPv6 addresses as
/// IPv4 the way `@fastify/proxy-addr` does.
fn contains(subnet: &TrustedSubnet, address: IpAddr) -> bool {
    let address = match address {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(address, IpAddr::V4),
        IpAddr::V4(_) => address,
    };
    let prefix = u32::from(subnet.prefix_length);
    match (subnet.address, address) {
        (IpAddr::V4(network), IpAddr::V4(address)) => shares_prefix(
            u128::from(u32::from(network)),
            u128::from(u32::from(address)),
            prefix,
            32,
        ),
        (IpAddr::V6(network), IpAddr::V6(address)) => {
            shares_prefix(u128::from(network), u128::from(address), prefix, 128)
        }
        (IpAddr::V6(network), IpAddr::V4(address))
            if prefix >= 96 && network.to_ipv4_mapped().is_some() =>
        {
            shares_prefix(
                u128::from(network),
                u128::from(address.to_ipv6_mapped()),
                prefix,
                128,
            )
        }
        _ => false,
    }
}

fn shares_prefix(network: u128, address: u128, prefix: u32, bits: u32) -> bool {
    let ignored = bits - prefix;
    network.checked_shr(ignored).unwrap_or(0) == address.checked_shr(ignored).unwrap_or(0)
}
