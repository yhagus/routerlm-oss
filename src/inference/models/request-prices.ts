import { doWindowPricesApplyAt } from '@/pricing-windows/models/pricing-window-activity';
import { resolvedWindowPrices } from '@/pricing-windows/models/resolved-window-prices';
import {
  type Snapshot,
  type SnapshotUpstreamModel,
  standardPricesOf,
  visibleUpstreamModelOfProvider,
} from '@/snapshot/models/snapshot';
import type { UpstreamModelPrices } from '@/usage/models/usage-job';
import type { ServiceTier } from './internal-format';
import type { AttemptPath } from './route-selection';

export interface RequestPrices {
  prices: UpstreamModelPrices;
  pricingWindowName: string | null;
}

export function pricesForRequest(
  upstreamModel: SnapshotUpstreamModel,
  tier: ServiceTier | null,
  receivedAt: Date,
): RequestPrices {
  const standard = standardPricesOf(upstreamModel);
  if (tier !== null) {
    return { prices: { ...standard, ...upstreamModel.tierPrices[tier] }, pricingWindowName: null };
  }
  const applyingWindow = upstreamModel.pricingWindows.find((window) =>
    doWindowPricesApplyAt(window, receivedAt),
  );
  if (applyingWindow === undefined) {
    return { prices: standard, pricingWindowName: null };
  }
  return {
    prices: resolvedWindowPrices(standard, applyingWindow.windowPrices),
    pricingWindowName: applyingWindow.name,
  };
}

export function pricedUpstreamModelOf(
  snapshot: Snapshot,
  { upstreamModel: routedUpstreamModel, ownerUserId }: AttemptPath,
  servedModelName: string | null,
): SnapshotUpstreamModel {
  if (servedModelName === null || servedModelName === routedUpstreamModel.upstreamModelId) {
    return routedUpstreamModel;
  }
  const servedUpstreamModel = visibleUpstreamModelOfProvider(
    snapshot,
    routedUpstreamModel.provider.id,
    servedModelName,
    ownerUserId,
  );
  return servedUpstreamModel ?? routedUpstreamModel;
}
