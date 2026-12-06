import type { CreatedApiKey } from '~/lib/api-keys';
import { acceptsApiKey, offersSignIn, type Provider, type UpstreamModel } from '~/lib/upstream';

export const SETUP_PATH = '/setup';

export const SETUP_STEPS = [
  { key: 'account', label: 'Account' },
  { key: 'provider', label: 'Provider' },
  { key: 'api-key', label: 'API key' },
  { key: 'first-call', label: 'First call' },
] as const;

export type SetupStepKey = (typeof SETUP_STEPS)[number]['key'];

export const FIRST_API_KEY_NAME = 'My first app';
export const API_KEY_PLACEHOLDER = '$ROUTERLM_API_KEY';

const QUICK_PICK_SLUGS = [
  'openai',
  'anthropic',
  'google-gemini',
  'deepseek',
  'openrouter',
  'moonshot',
];

export function isConnectable(provider: Provider): boolean {
  return provider.isEnabled && (acceptsApiKey(provider) || offersSignIn(provider));
}

export function quickPickProviders(providers: Provider[]): Provider[] {
  return QUICK_PICK_SLUGS.map((slug) =>
    providers.find((provider) => provider.slug === slug),
  ).filter((provider): provider is Provider => provider !== undefined);
}

export function firstCallModel(
  provider: Pick<Provider, 'id'>,
  upstreamModels: UpstreamModel[],
): UpstreamModel | null {
  const chatModels = upstreamModels.filter(
    (model) => model.providerId === provider.id && model.isEnabled && model.kind === 'chat',
  );
  const newestFirst = [...chatModels].sort((first, second) =>
    (second.releaseDate ?? '').localeCompare(first.releaseDate ?? ''),
  );
  return newestFirst[0] ?? null;
}

export interface ConnectedProvider {
  provider: Provider;
  accountName: string;
  model: UpstreamModel | null;
}

export interface SetupProgress {
  connected: ConnectedProvider | null;
  hasApiKey: boolean;
}

export function resumeStep(progress: SetupProgress): SetupStepKey {
  if (!progress.connected) return 'provider';
  if (!progress.hasApiKey) return 'api-key';
  return 'first-call';
}

export function firstCallCurl(options: {
  gatewayUrl: string;
  apiKey: CreatedApiKey | null;
  modelName: string;
}): string {
  const key = options.apiKey?.key ?? API_KEY_PLACEHOLDER;
  const body = JSON.stringify({
    model: options.modelName,
    messages: [{ role: 'user', content: 'Say hello in one sentence.' }],
  });
  return [
    `curl ${options.gatewayUrl}/v1/chat/completions \\`,
    `  -H "Authorization: Bearer ${key}" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${body}'`,
  ].join('\n');
}
