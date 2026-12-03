import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Hinoki Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'hinoki');
    if (!provider) throw new Error('the Catalog has no Hinoki Provider');
    return provider;
  }

  it('ships Hinoki as one bearer-key Provider on all three chat protocols, with no Terms Risk', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Hinoki',
      logo: 'hinoki',
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://inference.hinoki.security/v1',
        },
        {
          kind: 'chat',
          protocol: 'anthropic-messages',
          baseUrl: 'https://inference.hinoki.security',
        },
        {
          kind: 'chat',
          protocol: 'openai-responses',
          baseUrl: 'https://inference.hinoki.security/v1',
        },
      ],
      authStyle: 'bearer',
      termsRisk: false,
      verified: true,
      credentialKinds: ['api-key'],
      quirks: {},
    });
    expect(provider.oauthLogin).toBeUndefined();
    expect(provider.plans).toBeUndefined();
    expect(provider.pricingWindows).toBeUndefined();
  });

  it('ships Hinoki Offensive One at its published prices and context', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels).toHaveLength(1);
    expect(upstreamModels[0]).toMatchObject({
      upstreamModelId: 'hinoki-offensive',
      name: 'Hinoki Offensive One',
      releaseDate: '2026-10-27',
      protocols: ['openai-chat', 'anthropic-messages', 'openai-responses'],
      capabilities: ['vision', 'tools', 'reasoning', 'structured-output'],
      contextSize: 1048576,
      maxOutputTokens: null,
      inputPrice: 0.8,
      outputPrice: 1.2,
      cacheReadPrice: 0.08,
      cacheWritePrice: null,
    });
    expect(upstreamModels[0].windowPrices).toBeUndefined();
  });
});
