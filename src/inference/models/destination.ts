import { mayUseModel, mayUseUpstreamModels } from '@/api-keys/models/api-key';
import type { ModelKind } from '@/db/schemas';
import { DIRECT_UPSTREAM_SLUG } from '@/libs/models/direct-upstream';
import {
  isUpstreamModelReachableDirectly,
  isUpstreamModelUsable,
  isVisibleTo,
  modelsOwnedBy,
  providerAccountsOf,
  type Snapshot,
  type SnapshotModel,
  type SnapshotUpstreamModel,
  visibleProviderBySlug,
  visibleUpstreamModelOfProvider,
} from '@/snapshot/models/snapshot';
import { GatewayError } from './gateway-error';
import type { InferenceCaller, ProbeTarget } from './inference';
import type { AttemptPath, AttemptTarget } from './route-selection';

export type Destination = FallbackDestination | ProbeDestination;

export const GROUP_SEPARATOR = '/';

export const DIRECT_UPSTREAM_PREFIX = `${DIRECT_UPSTREAM_SLUG}${GROUP_SEPARATOR}`;

export type ClientModelTarget =
  | { kind: 'model'; model: SnapshotModel }
  | { kind: 'upstream-model'; upstreamModel: SnapshotUpstreamModel };

interface ResolvedNames {
  persona?: string[];
  model: SnapshotModel | null;
  id: string;
  name: string;
}

export interface FallbackDestination extends ResolvedNames {
  kind: 'fallback';
  paths: AttemptPath[];
}

export interface ProbeDestination extends ResolvedNames {
  kind: 'probe';
  target: AttemptTarget;
  totalTimeoutMs: number;
}

export function workspaceOwnerOf(caller: InferenceCaller): string {
  return caller.kind === 'api-key' ? caller.principal.userId : caller.userId;
}

export function clientModelTargetOf(
  snapshot: Snapshot,
  name: string,
  caller: InferenceCaller,
): ClientModelTarget {
  const ownersModels = modelsOwnedBy(snapshot, workspaceOwnerOf(caller));
  if (!ownersModels.has(name) && name.startsWith(DIRECT_UPSTREAM_PREFIX)) {
    return { kind: 'upstream-model', upstreamModel: directUpstreamModel(snapshot, name, caller) };
  }
  return { kind: 'model', model: usableModel(ownersModels, name, caller) };
}

function directUpstreamModel(
  snapshot: Snapshot,
  name: string,
  caller: InferenceCaller,
): SnapshotUpstreamModel {
  const ownerUserId = workspaceOwnerOf(caller);
  const upstreamModel = findUpstreamModelByDirectName(snapshot, name, ownerUserId);
  const isReachable =
    caller.kind === 'api-key' &&
    mayUseUpstreamModels(caller.principal) &&
    upstreamModel !== undefined &&
    isUpstreamModelReachableDirectly(upstreamModel, ownerUserId);
  if (!isReachable) {
    throw modelNotFound(name);
  }
  return upstreamModel;
}

function findUpstreamModelByDirectName(
  snapshot: Snapshot,
  name: string,
  ownerUserId: string,
): SnapshotUpstreamModel | undefined {
  const providerPath = name.slice(DIRECT_UPSTREAM_PREFIX.length);
  const separatorIndex = providerPath.indexOf(GROUP_SEPARATOR);
  if (separatorIndex === -1) {
    return undefined;
  }
  const providerSlug = providerPath.slice(0, separatorIndex);
  const upstreamModelName = providerPath.slice(separatorIndex + 1);
  const provider = visibleProviderBySlug(snapshot, providerSlug, ownerUserId);
  return (
    provider &&
    visibleUpstreamModelOfProvider(snapshot, provider.id, upstreamModelName, ownerUserId)
  );
}

function modelNotFound(name: string): GatewayError {
  return new GatewayError('model_not_found', `The Model "${name}" does not exist`, 'client');
}

function usableModel(
  ownersModels: ReadonlyMap<string, SnapshotModel>,
  name: string,
  caller: InferenceCaller,
): SnapshotModel {
  const model = findModelByClientName(ownersModels, name);
  if (!model?.isEnabled) {
    throw modelNotFound(name);
  }
  if (caller.kind === 'api-key' && !mayUseModel(caller.principal, model)) {
    throw new GatewayError(
      'model_not_allowed',
      `This API Key may not use the Model "${name}"`,
      'client',
    );
  }
  return model;
}

function findModelByClientName(
  ownersModels: ReadonlyMap<string, SnapshotModel>,
  name: string,
): SnapshotModel | undefined {
  const exactMatch = ownersModels.get(name);
  if (exactMatch) {
    return exactMatch;
  }
  const separatorIndex = name.indexOf(GROUP_SEPARATOR);
  if (separatorIndex === -1) {
    return undefined;
  }
  const groupSlug = name.slice(0, separatorIndex);
  const model = ownersModels.get(name.slice(separatorIndex + 1));
  return model?.groupSlugs.includes(groupSlug) ? model : undefined;
}

export function upstreamModelServedHere(
  snapshot: Snapshot,
  upstreamModelRowId: string,
  endpointKind: ModelKind,
  ownerUserId: string,
): SnapshotUpstreamModel {
  const upstreamModel = snapshot.upstreamModelsById.get(upstreamModelRowId);
  if (
    upstreamModel === undefined ||
    !isVisibleTo(upstreamModel, ownerUserId) ||
    !isUpstreamModelUsable(upstreamModel)
  ) {
    throw new GatewayError(
      'model_not_found',
      `The Upstream Model "${upstreamModelRowId}" does not exist`,
      'client',
    );
  }
  assertKindServedHere(
    `Upstream Model "${upstreamModel.upstreamModelId}"`,
    upstreamModel.kind,
    endpointKind,
  );
  return upstreamModel;
}

export function probeDestination(
  snapshot: Snapshot,
  { upstreamModelId, providerAccountId, totalTimeoutMs }: ProbeTarget,
  endpointKind: ModelKind,
  ownerUserId: string,
): ProbeDestination {
  const upstreamModel = snapshot.upstreamModelsById.get(upstreamModelId);
  const providerAccount =
    upstreamModel &&
    isVisibleTo(upstreamModel, ownerUserId) &&
    providerAccountsOf(upstreamModel, ownerUserId).find(
      (account) => account.id === providerAccountId,
    );
  if (!upstreamModel || !providerAccount) {
    throw new GatewayError(
      'model_not_found',
      `The Upstream Model "${upstreamModelId}" has no Provider Account "${providerAccountId}"`,
      'client',
    );
  }
  assertKindServedHere(
    `Upstream Model "${upstreamModel.upstreamModelId}"`,
    upstreamModel.kind,
    endpointKind,
  );
  return {
    kind: 'probe',
    model: null,
    id: upstreamModel.id,
    name: upstreamModel.upstreamModelId,
    target: { route: null, upstreamModel, providerAccount, ownerUserId: providerAccount.userId },
    totalTimeoutMs,
  };
}

export function assertKindServedHere(
  named: string,
  itsKind: ModelKind,
  endpointKind: ModelKind,
): void {
  if (itsKind !== endpointKind) {
    throw new GatewayError(
      'invalid_request',
      `The ${named} has the Kind ${itsKind}, but this endpoint serves the Kind ${endpointKind}`,
      'client',
    );
  }
}
