use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum GatewayErrorCode {
    InvalidRequest,
    NoCapableRoute,
    InvalidApiKey,
    SpendLimitReached,
    ModelAllowanceSpendLimitReached,
    ModelAllowanceRequestRateExceeded,
    ModelNotAllowed,
    ModelNotFound,
    RequestTooLarge,
    RequestRateExceeded,
    ConcurrencyWaitExceeded,
    UpstreamRateLimited,
    UpstreamError,
    UpstreamTimeout,
    ChatEngineNotReady,
}

impl GatewayErrorCode {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::NoCapableRoute => "no_capable_route",
            Self::InvalidApiKey => "invalid_api_key",
            Self::SpendLimitReached => "spend_limit_reached",
            Self::ModelAllowanceSpendLimitReached => "model_allowance_spend_limit_reached",
            Self::ModelAllowanceRequestRateExceeded => "model_allowance_request_rate_exceeded",
            Self::ModelNotAllowed => "model_not_allowed",
            Self::ModelNotFound => "model_not_found",
            Self::RequestTooLarge => "request_too_large",
            Self::RequestRateExceeded => "request_rate_exceeded",
            Self::ConcurrencyWaitExceeded => "concurrency_wait_exceeded",
            Self::UpstreamRateLimited => "upstream_rate_limited",
            Self::UpstreamError => "upstream_error",
            Self::UpstreamTimeout => "upstream_timeout",
            Self::ChatEngineNotReady => "chat_engine_not_ready",
        }
    }

    pub(crate) fn status(self) -> u16 {
        match self {
            Self::InvalidRequest | Self::NoCapableRoute => 400,
            Self::InvalidApiKey => 401,
            Self::SpendLimitReached | Self::ModelAllowanceSpendLimitReached => 402,
            Self::ModelNotAllowed => 403,
            Self::ModelNotFound => 404,
            Self::RequestTooLarge => 413,
            Self::RequestRateExceeded
            | Self::ModelAllowanceRequestRateExceeded
            | Self::ConcurrencyWaitExceeded
            | Self::UpstreamRateLimited => 429,
            Self::UpstreamError => 502,
            Self::UpstreamTimeout => 504,
            Self::ChatEngineNotReady => 503,
        }
    }
}

pub(crate) const CONCURRENCY_WAIT_RETRY_AFTER_SECONDS: u64 = 1;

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
    pub(crate) model_allowance_id: Option<String>,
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
            model_allowance_id: None,
        }
    }

    pub(crate) fn gateway(code: GatewayErrorCode, message: impl Into<String>) -> Self {
        Self::new(code, message, ErrorOrigin::Gateway)
    }

    pub(crate) fn client(code: GatewayErrorCode, message: impl Into<String>) -> Self {
        Self::new(code, message, ErrorOrigin::Client)
    }

    pub(crate) fn client_for_model_allowance(
        code: GatewayErrorCode,
        message: impl Into<String>,
        model_allowance_id: impl Into<String>,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            origin: ErrorOrigin::Client,
            model_allowance_id: Some(model_allowance_id.into()),
        }
    }

    pub(crate) fn status(&self) -> u16 {
        self.code.status()
    }
}
