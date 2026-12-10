import type { SpendLimitMode } from '@/db/schemas';

export interface ModelAllowance {
  id: string;
  label: string | null;
  modelIds: string[];
  modelGroupIds: string[];
  spendLimit: number | null;
  spent: number;
  requestRate: number | null;
  concurrencyLimit: number | null;
  priority: number | null;
}

export interface CustomerApiKey {
  id: string;
  keyId: string;
  name: string;
  customerId: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  allowedModelIds: string[];
  directUpstreamAccess: boolean;
  spendLimit: number | null;
  spendLimitMode: SpendLimitMode;
  spent: number;
  requestRate: number | null;
  concurrencyLimit: number | null;
  modelAllowances: ModelAllowance[];
}

export interface IssuedCustomerApiKey {
  apiKey: CustomerApiKey;
  key: string;
}

export interface CustomerApiKeyPage {
  keys: CustomerApiKey[];
  nextPageToken: string | null;
}
