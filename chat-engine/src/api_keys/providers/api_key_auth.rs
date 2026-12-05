//! API Key authentication against the snapshot, the counterpart of
//! `src/api-keys/providers/api-key-auth.ts` and the `ApiKeyProvider` of
//! `@nestjs/authentication` it extends: `Authorization: Bearer
//! rlm_<16 hex id>_<43 base64url secret>`, verified by the SHA-256 of the
//! whole key, compared in constant time even for an unknown id.

use axum::http::HeaderMap;
use axum::http::header::AUTHORIZATION;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use sha2::{Digest as _, Sha256};
use time::OffsetDateTime;

use crate::api_keys::models::api_key::ApiKeyPrincipal;
use crate::libs::models::iso_date::parse_iso;
use crate::snapshot::models::snapshot::Snapshot;

const API_KEY_PREFIX: &str = "rlm_";
const KEY_ID_LENGTH: usize = 16;
const SECRET_LENGTH: usize = 43;
const REALM_CHALLENGE: &str = "Bearer realm=\"api\"";

/// Why a request carries no usable API Key. Each answers 401 with its own
/// `WWW-Authenticate` challenge, as the authentication guard does.
#[derive(Clone, Copy, Debug)]
pub(crate) enum AuthFailure {
    MissingCredentials,
    MalformedAuthorizationHeader,
    MalformedApiKey,
    InvalidApiKey,
    ApiKeyExpired,
}

impl AuthFailure {
    /// The `WWW-Authenticate` header the guard sends (RFC 6750 §3.1).
    pub(crate) fn challenge(self) -> String {
        let description = match self {
            Self::MissingCredentials => return REALM_CHALLENGE.to_owned(),
            Self::MalformedAuthorizationHeader => "malformed authorization header",
            Self::MalformedApiKey => "malformed api key",
            Self::InvalidApiKey => "invalid api key",
            Self::ApiKeyExpired => "api key expired",
        };
        format!("{REALM_CHALLENGE}, error=\"invalid_token\", error_description=\"{description}\"")
    }
}

/// The caller of a request whose headers were normalized by
/// `with_api_key_as_bearer`.
pub(crate) fn authenticate(
    headers: &HeaderMap,
    snapshot: &Snapshot,
) -> Result<ApiKeyPrincipal, AuthFailure> {
    let authorization = headers
        .get(AUTHORIZATION)
        .map(|value| String::from_utf8_lossy(value.as_bytes()).into_owned())
        .unwrap_or_default();
    let token = bearer_token_of(&authorization)?;
    if !token.starts_with(API_KEY_PREFIX) {
        return Err(AuthFailure::MissingCredentials);
    }
    let key_id = key_id_of(token).ok_or(AuthFailure::MalformedApiKey)?;
    let found = snapshot.api_keys_by_key_id.get(key_id);
    let hash = found.map_or_else(|| sha256_base64url(""), |key| key.hash.clone());
    let matches = equals_in_constant_time(sha256_base64url(token).as_bytes(), hash.as_bytes());
    let Some(found) = found.filter(|_| matches) else {
        return Err(AuthFailure::InvalidApiKey);
    };
    if let Some(expires_at) = &found.expires_at {
        let has_expired = parse_iso(expires_at)
            .map_or(true, |expires_at| OffsetDateTime::now_utc() >= expires_at);
        if has_expired {
            return Err(AuthFailure::ApiKeyExpired);
        }
    }
    Ok(ApiKeyPrincipal {
        api_key_id: found.id.clone(),
        api_key_name: found.name.clone(),
        allowance: crate::snapshot::models::snapshot::ModelAllowance {
            allowed_model_ids: found.allowed_model_ids.clone(),
            allowed_model_group_ids: found.allowed_model_group_ids.clone(),
        },
        has_direct_upstream_access: found.has_direct_upstream_access,
        customer: found.customer.clone(),
        has_response_cache: found.has_response_cache,
        spend_limit: found.spend_limit,
        request_rate: found.request_rate,
        concurrency_limit: found.concurrency_limit,
    })
}

/// `bearerToken`: the token of a `Bearer` header. A header naming another
/// scheme, or none, carries no credentials for this provider.
fn bearer_token_of(authorization: &str) -> Result<&str, AuthFailure> {
    if authorization.is_empty() {
        return Err(AuthFailure::MissingCredentials);
    }
    let mut words = authorization.split_whitespace();
    let scheme = words.next().unwrap_or_default();
    if !scheme.eq_ignore_ascii_case("bearer") {
        return Err(AuthFailure::MissingCredentials);
    }
    match (words.next(), words.next()) {
        (Some(token), None) => Ok(token),
        _ => Err(AuthFailure::MalformedAuthorizationHeader),
    }
}

/// The key id of a token of the shape `API_KEY_PATTERN` accepts.
fn key_id_of(token: &str) -> Option<&str> {
    let rest = token.strip_prefix(API_KEY_PREFIX)?;
    let (key_id, secret) = rest.split_at_checked(KEY_ID_LENGTH)?;
    let secret = secret.strip_prefix('_')?;
    let is_key_id = key_id
        .bytes()
        .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte));
    let is_secret = secret.len() == SECRET_LENGTH
        && secret
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
    (is_key_id && is_secret).then_some(key_id)
}

fn sha256_base64url(text: &str) -> String {
    BASE64URL.encode(Sha256::digest(text.as_bytes()))
}

/// `safeEqual`: compares every byte whatever the first difference (the
/// length is not secret).
fn equals_in_constant_time(left: &[u8], right: &[u8]) -> bool {
    left.len() == right.len()
        && left
            .iter()
            .zip(right)
            .fold(0u8, |difference, (a, b)| difference | (a ^ b))
            == 0
}
