import { createHash } from 'node:crypto';
import { BadGatewayException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import type { ProviderEndpoint } from '@/db/schemas';
import { candidateSchema, type Candidate } from '@/upstream/schemas/model-discovery.schema';
import { discoveredCapabilities } from './discovered-capabilities';
import type { UpstreamModel } from './upstream-model';
import type { Provider } from './provider';

export function discoveryTarget(provider: Provider, protocol: string) {
  const endpoint = provider.endpoints.find((item) => item.protocol === protocol);
  if (!endpoint) throw new ConflictException('Endpoint changed. Fetch models again.');
  const { kind, baseUrl, discoveryPath } = endpoint;
  const revision = createHash('sha256')
    .update(
      JSON.stringify([provider.id, protocol, kind, baseUrl, discoveryPath, provider.authStyle]),
    )
    .digest('hex');
  return { endpoint, revision };
}

export function listingUrls(endpoint: ProviderEndpoint) {
  const url = new URL(endpoint.baseUrl);
  const prefix = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  const paths = endpoint.discoveryPath
    ? [endpoint.discoveryPath]
    : [prefix + '/v1/models', prefix + '/models'];
  return paths.map((path) => {
    const listing = new URL(url.origin);
    listing.pathname = path;
    return listing.href;
  });
}

const fields = candidateSchema.shape;
const listedModel = candidateSchema.extend({
  name: fields.name.catch(undefined),
  contextSize: fields.contextSize.catch(undefined),
  maxOutputTokens: fields.maxOutputTokens.catch(undefined),
  inputPrice: fields.inputPrice.catch(undefined),
  outputPrice: fields.outputPrice.catch(undefined),
  cacheReadPrice: fields.cacheReadPrice.catch(undefined),
  cacheWritePrice: fields.cacheWritePrice.catch(undefined),
});
const listing = z.object({
  data: z.array(z.unknown()),
  has_more: z.unknown().optional(),
  next: z.unknown().optional(),
  next_page_token: z.unknown().optional(),
});
export interface PreviewRow {
  id: string;
  status: 'New' | 'Update available' | 'Unchanged' | 'Invalid';
  reason?: string;
  model?: Candidate;
}
export interface Preview {
  url: string;
  revision: string;
  more: boolean;
  rows: PreviewRow[];
}

export function missingFields(model: Candidate, current: UpstreamModel) {
  const updates: Partial<UpstreamModel> = {};
  if (current.name === null && model.name) updates.name = model.name;
  for (const key of [
    'contextSize',
    'maxOutputTokens',
    'inputPrice',
    'outputPrice',
    'cacheReadPrice',
    'cacheWritePrice',
  ] as const) {
    if (current[key] === null && model[key] !== undefined) updates[key] = model[key];
  }
  return updates;
}

export function incompatible(
  model: Candidate,
  endpoint: ProviderEndpoint,
  current?: UpstreamModel,
) {
  return (
    (model.kind !== undefined && model.kind !== endpoint.kind) ||
    (current !== undefined && current.kind !== endpoint.kind)
  );
}

export function preview(body: unknown, endpoint: ProviderEndpoint, stored: UpstreamModel[]) {
  const result = listing.safeParse(body);
  if (!result.success)
    throw new BadGatewayException('Unsupported model list. Expected an object with a data array.');
  const existing = new Map(stored.map((row) => [row.upstreamModelId, row]));
  const rows: PreviewRow[] = [];
  const seen = new Map<string, PreviewRow>();
  for (const [index, value] of result.data.data.entries()) {
    const raw = z.record(z.string(), z.unknown()).safeParse(value);
    const item = raw.success ? raw.data : {};
    const parsed = listedModel.safeParse({
      ...item,
      capabilities: discoveredCapabilities(item, endpoint.kind),
      kind: item.kind ?? undefined,
      contextSize: item.contextSize ?? item.context_length ?? undefined,
      maxOutputTokens: item.maxOutputTokens ?? item.max_output_tokens ?? undefined,
    });
    const id = typeof item.id === 'string' && item.id.trim() ? item.id : '';
    const previous = seen.get(id);
    if (previous) {
      if (!parsed.success || JSON.stringify(previous.model) !== JSON.stringify(parsed.data)) {
        previous.status = 'Invalid';
        previous.reason = 'Conflicting duplicate ID';
        delete previous.model;
      }
      continue;
    }
    const row: PreviewRow = { id: id || `Entry ${index + 1}`, status: 'Invalid' };
    rows.push(row);
    if (id) seen.set(id, row);
    if (!parsed.success) {
      row.reason = 'Invalid ID or unsupported model kind';
      continue;
    }
    const current = existing.get(id);
    if (incompatible(parsed.data, endpoint, current)) {
      row.reason = 'Incompatible model kind';
      continue;
    }
    row.model = parsed.data;
    if (!current) row.status = 'New';
    else if (Object.keys(missingFields(parsed.data, current)).length)
      row.status = 'Update available';
    else {
      row.status = 'Unchanged';
      row.reason = 'No missing metadata to fill';
    }
  }
  return {
    rows,
    more: Boolean(result.data.has_more || result.data.next || result.data.next_page_token),
  };
}
