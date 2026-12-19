import type { StoredProviderQuirks } from '@/catalog/schemas/catalog.schema';
import {
  allModelsOf,
  type Snapshot,
  type SnapshotApiKey,
  type SnapshotModel,
  type SnapshotProvider,
  type SnapshotRoute,
  type SnapshotUpstreamModel,
} from './snapshot';

export const PUBLISHED_SNAPSHOT_FORMAT_VERSION = 6;
export const PUBLISHED_SNAPSHOT_KEY = 'routerlm:chat-engine:snapshot';
export const SNAPSHOT_PUBLISHED_CHANNEL = 'routerlm:chat-engine:snapshot-published';

export interface PublishedSnapshot {
  formatVersion: typeof PUBLISHED_SNAPSHOT_FORMAT_VERSION;
  publishedAt: string;
  snapshot: SerializedSnapshot;
}

export interface SerializedSnapshot {
  apiKeys: SerializedApiKey[];
  providers: SerializedProvider[];
  upstreamModels: SerializedUpstreamModel[];
  models: SerializedModel[];
  allowsPrivateUpstreams: boolean;
  identifiesGatewayUpstream: boolean;
  capturesPrompts: boolean;
  affinityIdleMinutes: number;
  affinityGraceSeconds: number;
  responseCacheTtlSeconds: number;
  concurrencyWaitSeconds: number;
}

export interface SerializedApiKey extends Omit<SnapshotApiKey, 'expiresAt'> {
  keyId: string;
  expiresAt: string | null;
}

export type SerializedProviderQuirks =
  | { isValid: true; quirks: StoredProviderQuirks }
  | { isValid: false; error: string };

export interface SerializedProvider extends Omit<SnapshotProvider, 'quirks'> {
  quirks: SerializedProviderQuirks;
}

export interface SerializedUpstreamModel extends Omit<
  SnapshotUpstreamModel,
  'createdAt' | 'provider'
> {
  createdAt: string;
  providerId: string;
}

export interface SerializedRoute extends Omit<SnapshotRoute, 'upstreamModel'> {
  upstreamModelId: string;
}

export interface SerializedModel extends Omit<SnapshotModel, 'createdAt' | 'routes'> {
  createdAt: string;
  routes: SerializedRoute[];
}

export function publishedSnapshotOf(snapshot: Snapshot, publishedAt: Date): PublishedSnapshot {
  return {
    formatVersion: PUBLISHED_SNAPSHOT_FORMAT_VERSION,
    publishedAt: publishedAt.toISOString(),
    snapshot: serializedSnapshotOf(snapshot),
  };
}

function serializedSnapshotOf(snapshot: Snapshot): SerializedSnapshot {
  const upstreamModels = [...snapshot.upstreamModelsById.values()];
  const providersById = new Map(
    upstreamModels.map((upstreamModel) => [upstreamModel.provider.id, upstreamModel.provider]),
  );
  return {
    apiKeys: [...snapshot.apiKeysByKeyId].map(([keyId, apiKey]) =>
      serializedApiKeyOf(keyId, apiKey),
    ),
    providers: [...providersById.values()].map(serializedProviderOf),
    upstreamModels: upstreamModels.map(serializedUpstreamModelOf),
    models: allModelsOf(snapshot).map(serializedModelOf),
    allowsPrivateUpstreams: snapshot.allowsPrivateUpstreams,
    identifiesGatewayUpstream: snapshot.identifiesGatewayUpstream,
    capturesPrompts: snapshot.capturesPrompts,
    affinityIdleMinutes: snapshot.affinityIdleMinutes,
    affinityGraceSeconds: snapshot.affinityGraceSeconds,
    responseCacheTtlSeconds: snapshot.responseCacheTtlSeconds,
    concurrencyWaitSeconds: snapshot.concurrencyWaitSeconds,
  };
}

function serializedApiKeyOf(keyId: string, apiKey: SnapshotApiKey): SerializedApiKey {
  return { ...apiKey, keyId, expiresAt: apiKey.expiresAt?.toISOString() ?? null };
}

function serializedProviderOf(provider: SnapshotProvider): SerializedProvider {
  const quirks: SerializedProviderQuirks = provider.quirks.success
    ? { isValid: true, quirks: provider.quirks.data }
    : { isValid: false, error: provider.quirks.error.message };
  return { ...provider, quirks };
}

function serializedUpstreamModelOf(upstreamModel: SnapshotUpstreamModel): SerializedUpstreamModel {
  const { provider, createdAt, ...fields } = upstreamModel;
  return { ...fields, createdAt: createdAt.toISOString(), providerId: provider.id };
}

function serializedModelOf(model: SnapshotModel): SerializedModel {
  return {
    ...model,
    createdAt: model.createdAt.toISOString(),
    routes: model.routes.map(({ upstreamModel, ...route }) => ({
      ...route,
      upstreamModelId: upstreamModel.id,
    })),
  };
}
