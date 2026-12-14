export interface PerchModelAddress {
  manualModelOptionId?: string;
  roostModelChoice?: string;
}

const ROOST_TIERS: Readonly<Record<string, string>> = {
  perch: 'standard',
  'perch-standard-max': 'standard_max',
  'perch-pro': 'pro',
  'perch-pro-max': 'pro_max',
};

export function perchAddressOf(upstreamModelId: string): PerchModelAddress {
  const roost = Object.hasOwn(ROOST_TIERS, upstreamModelId)
    ? ROOST_TIERS[upstreamModelId]
    : undefined;
  if (roost !== undefined) {
    return { roostModelChoice: roost };
  }
  return { manualModelOptionId: upstreamModelId };
}
