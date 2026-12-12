import type { Provider, ProviderAccount, UpstreamModel } from '~/lib/upstream';

export const CLIENT_GUIDE_PROVIDER_ID = 'routerlm';
export const CLIENT_GUIDE_API_KEY_ENV = 'ROUTERLM_API_KEY';

const GATEWAY_URL_PLACEHOLDER = 'https://gateway.example.com';

export interface ClientGuideTarget {
  provider: Provider;
  upstreamModel: UpstreamModel;
}

type Modality = 'text' | 'image' | 'audio' | 'video';

interface Modalities {
  input: Modality[];
  output: Modality[];
}

interface KeyedTarget {
  target: ClientGuideTarget;
  key: string;
}

export function directUpstreamModelId(
  provider: Pick<Provider, 'slug'>,
  upstreamModel: Pick<UpstreamModel, 'upstreamModelId'>,
): string {
  return `upstream/${provider.slug}/${upstreamModel.upstreamModelId}`;
}

export function opencodeModelKey(modelId: string): string {
  const key = modelId
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return key === '' ? 'model' : key;
}

export function opencodeModalities(
  model: Pick<UpstreamModel, 'kind' | 'capabilities' | 'maxInputImages'>,
): Modalities {
  const accepts = (capability: UpstreamModel['capabilities'][number]): boolean =>
    model.capabilities.includes(capability);
  switch (model.kind) {
    case 'chat':
      return { input: accepts('vision') ? ['text', 'image'] : ['text'], output: ['text'] };
    case 'image':
      return {
        input: (model.maxInputImages ?? 0) > 0 ? ['text', 'image'] : ['text'],
        output: ['image'],
      };
    case 'speech':
      return { input: ['text'], output: ['audio'] };
    case 'transcription':
      return { input: ['audio'], output: ['text'] };
    case 'video':
      return {
        input:
          accepts('first-frame') || accepts('last-frame') || accepts('reference-images')
            ? ['text', 'image']
            : ['text'],
        output: ['video'],
      };
  }
}

function keyedTargets(targets: ClientGuideTarget[]): KeyedTarget[] {
  const used = new Set<string>();
  return targets.map((target) => {
    const base = opencodeModelKey(target.upstreamModel.upstreamModelId);
    let key = base;
    let suffix = 2;
    while (used.has(key)) {
      key = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(key);
    return { target, key };
  });
}

export function opencodeClientGuide(targets: ClientGuideTarget[]): string {
  const keyed = keyedTargets(targets);
  const models = Object.fromEntries(
    keyed.map(({ target, key }) => [
      key,
      {
        id: directUpstreamModelId(target.provider, target.upstreamModel),
        name: target.upstreamModel.name ?? target.upstreamModel.upstreamModelId,
        modalities: opencodeModalities(target.upstreamModel),
      },
    ]),
  );
  const firstKey = keyed[0]?.key;
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      ...(firstKey === undefined ? {} : { model: `${CLIENT_GUIDE_PROVIDER_ID}/${firstKey}` }),
      provider: {
        [CLIENT_GUIDE_PROVIDER_ID]: {
          name: 'RouterLM',
          npm: '@ai-sdk/openai-compatible',
          options: {
            baseURL: `${GATEWAY_URL_PLACEHOLDER}/v1`,
            apiKey: `{env:${CLIENT_GUIDE_API_KEY_ENV}}`,
          },
          models,
        },
      },
    },
    null,
    2,
  );
}

export function clientGuideKeyLine(): string {
  return `export ${CLIENT_GUIDE_API_KEY_ENV}="rlm_…"`;
}

export function clientGuideBlockReason(
  provider: Pick<Provider, 'id' | 'isEnabled' | 'termsRisk'>,
  upstreamModel: Pick<UpstreamModel, 'isEnabled'>,
  providerAccounts: Pick<ProviderAccount, 'providerId' | 'isEnabled'>[] | undefined,
): string | null {
  if (!upstreamModel.isEnabled) return 'The Upstream Model is disabled.';
  if (!provider.isEnabled) return 'The Provider is disabled.';
  if (provider.termsRisk) {
    return 'The Provider is Terms Risk, so it serves only while the allow terms-risk Providers Setting is on.';
  }
  if (
    providerAccounts !== undefined &&
    !providerAccounts.some((account) => account.providerId === provider.id && account.isEnabled)
  ) {
    return 'The Provider has no enabled Provider Account.';
  }
  return null;
}

export function clientGuideWarnings(
  targets: ClientGuideTarget[],
  providerAccounts: Pick<ProviderAccount, 'providerId' | 'isEnabled'>[] | undefined,
): string[] {
  const reasons = new Set<string>();
  for (const target of targets) {
    const reason = clientGuideBlockReason(target.provider, target.upstreamModel, providerAccounts);
    if (reason !== null) reasons.add(reason);
  }
  return [...reasons];
}
