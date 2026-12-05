//! The prices a request is charged at, the counterpart of
//! `src/inference/models/request-prices.ts`.

use std::sync::Arc;

use serde_json::Value;
use time::OffsetDateTime;

use crate::inference::models::internal_format::ServiceTier;
use crate::pricing_windows::models::pricing_window_activity::do_window_prices_apply_at;
use crate::snapshot::models::snapshot::{Snapshot, SnapshotUpstreamModel, UpstreamModelPrices};

/// `RequestPrices`.
pub(crate) struct RequestPrices {
    pub(crate) prices: UpstreamModelPrices,
    pub(crate) pricing_window_name: Option<String>,
}

/// `pricesForRequest`: a served tier's prices over the standard ones; with no
/// tier, the first Pricing Window applying when the request was received,
/// its unset prices falling back to the standard ones.
pub(crate) fn prices_for_request(
    upstream_model: &SnapshotUpstreamModel,
    tier: Option<ServiceTier>,
    received_at: OffsetDateTime,
) -> RequestPrices {
    let standard = upstream_model.prices;
    if let Some(tier) = tier {
        return RequestPrices {
            prices: tier_prices_over(standard, upstream_model.tier_prices.get(tier.as_str())),
            pricing_window_name: None,
        };
    }
    let applying_window = upstream_model
        .pricing_windows
        .iter()
        .find(|window| do_window_prices_apply_at(window, received_at));
    let Some(window) = applying_window else {
        return RequestPrices {
            prices: standard,
            pricing_window_name: None,
        };
    };
    RequestPrices {
        prices: resolved_window_prices(standard, window.window_prices),
        pricing_window_name: Some(window.name.clone()),
    }
}

/// `{ ...standard, ...tierPrices[tier] }`: a price the tier names, even as
/// `null`, replaces the standard one.
fn tier_prices_over(
    standard: UpstreamModelPrices,
    tier_prices: Option<&Value>,
) -> UpstreamModelPrices {
    let Some(tier_prices) = tier_prices.and_then(Value::as_object) else {
        return standard;
    };
    let price = |name: &str, standard: Option<f64>| match tier_prices.get(name) {
        Some(value) => value.as_f64(),
        None => standard,
    };
    UpstreamModelPrices {
        input_price: price("inputPrice", standard.input_price),
        output_price: price("outputPrice", standard.output_price),
        cache_read_price: price("cacheReadPrice", standard.cache_read_price),
        cache_write_price: price("cacheWritePrice", standard.cache_write_price),
    }
}

/// `resolvedWindowPrices`: a window price that is not set keeps the standard
/// one.
fn resolved_window_prices(
    standard: UpstreamModelPrices,
    window_prices: UpstreamModelPrices,
) -> UpstreamModelPrices {
    UpstreamModelPrices {
        input_price: window_prices.input_price.or(standard.input_price),
        output_price: window_prices.output_price.or(standard.output_price),
        cache_read_price: window_prices.cache_read_price.or(standard.cache_read_price),
        cache_write_price: window_prices
            .cache_write_price
            .or(standard.cache_write_price),
    }
}

/// `pricedUpstreamModelOf`: the Upstream Model of the model the upstream says
/// it served, when it is another one of the same Provider.
pub(crate) fn priced_upstream_model_of(
    snapshot: &Snapshot,
    routed: &Arc<SnapshotUpstreamModel>,
    served_model_name: Option<&str>,
) -> Arc<SnapshotUpstreamModel> {
    let Some(served_model_name) =
        served_model_name.filter(|name| *name != routed.upstream_model_id)
    else {
        return Arc::clone(routed);
    };
    snapshot
        .upstream_models_by_provider_slug
        .get(&routed.provider.slug)
        .and_then(|models| models.get(served_model_name))
        .map_or_else(|| Arc::clone(routed), Arc::clone)
}
