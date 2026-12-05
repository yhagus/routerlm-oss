//! Errors the gateway answers a client with, the counterpart of
//! `src/inference/models/gateway-error.ts`. Each code has one HTTP status;
//! the origin says whose fault it was (ADR 0031).

use serde::Serialize;

/// `GATEWAY_ERROR_CODES` the chat engine can answer with so far.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum GatewayErrorCode {
    InvalidRequest,
    NoCapableRoute,
    InvalidApiKey,
    ModelNotAllowed,
    ModelNotFound,
    RequestTooLarge,
    UpstreamRateLimited,
    UpstreamError,
    UpstreamTimeout,
}

impl GatewayErrorCode {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::NoCapableRoute => "no_capable_route",
            Self::InvalidApiKey => "invalid_api_key",
            Self::ModelNotAllowed => "model_not_allowed",
            Self::ModelNotFound => "model_not_found",
            Self::RequestTooLarge => "request_too_large",
            Self::UpstreamRateLimited => "upstream_rate_limited",
            Self::UpstreamError => "upstream_error",
            Self::UpstreamTimeout => "upstream_timeout",
        }
    }

    /// `GATEWAY_ERROR_STATUS`.
    pub(crate) fn status(self) -> u16 {
        match self {
            Self::InvalidRequest | Self::NoCapableRoute => 400,
            Self::InvalidApiKey => 401,
            Self::ModelNotAllowed => 403,
            Self::ModelNotFound => 404,
            Self::RequestTooLarge => 413,
            Self::UpstreamRateLimited => 429,
            Self::UpstreamError => 502,
            Self::UpstreamTimeout => 504,
        }
    }
}

/// `ERROR_ORIGINS`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ErrorOrigin {
    Client,
    Upstream,
    Gateway,
}

#[derive(Clone, Debug)]
pub(crate) struct GatewayError {
    pub(crate) code: GatewayErrorCode,
    pub(crate) message: String,
    pub(crate) origin: ErrorOrigin,
}

impl GatewayError {
    pub(crate) fn new(
        code: GatewayErrorCode,
        message: impl Into<String>,
        origin: ErrorOrigin,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            origin,
        }
    }

    pub(crate) fn client(code: GatewayErrorCode, message: impl Into<String>) -> Self {
        Self::new(code, message, ErrorOrigin::Client)
    }

    pub(crate) fn status(&self) -> u16 {
        self.code.status()
    }
}
