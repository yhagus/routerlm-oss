import type { Provider, ProviderAccount, UpstreamModel } from '~/lib/upstream';

export const CLIENT_GUIDE_PROVIDER_ID = 'routerlm';
export const CLIENT_GUIDE_API_KEY_ENV = 'ROUTERLM_API_KEY';

const GATEWAY_URL_PLACEHOLDER = 'https://gateway.example.com';

export interface ClientGuideTarget {
  provider: Provider;
  upstreamModel: UpstreamModel;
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
        name: target.upstreamModel.name ?? target.upstreamModel.upstreamModelId,
        modelID: directUpstreamModelId(target.provider, target.upstreamModel),
      },
    ]),
  );
  const firstKey = keyed[0]?.key;
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      ...(firstKey === undefined ? {} : { model: `${CLIENT_GUIDE_PROVIDER_ID}/${firstKey}` }),
      providers: {
        [CLIENT_GUIDE_PROVIDER_ID]: {
          name: 'RouterLM',
          env: [CLIENT_GUIDE_API_KEY_ENV],
          package: '@opencode/ai/providers/openai-compatible',
          settings: { baseURL: `${GATEWAY_URL_PLACEHOLDER}/v1` },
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
