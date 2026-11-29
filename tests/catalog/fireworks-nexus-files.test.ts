import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Fireworks Nexus Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'fireworks-nexus');
    if (!provider) throw new Error('the Catalog has no fireworks-nexus Provider');
    return provider;
  }

  it('ships Fireworks Nexus verified on three global bearer-key endpoints with the Pro, Team and Enterprise Plans', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Fireworks Nexus',
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.fireworks.ai/inference/v1' },
        {
          kind: 'chat',
          protocol: 'openai-responses',
          baseUrl: 'https://api.fireworks.ai/inference/v1',
        },
        {
          kind: 'chat',
          protocol: 'anthropic-messages',
          baseUrl: 'https://api.fireworks.ai/inference',
        },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      termsRisk: false,
      quirks: { acceptsPromptCacheKey: true, notInPlanErrorCodes: ['FORBIDDEN'] },
      plans: [
        { value: 'Pro', name: 'Pro' },
        { value: 'Team', name: 'Team' },
        { value: 'Enterprise', name: 'Enterprise' },
      ],
    });
    expect(provider.verified).toBeUndefined();
    expect(provider.quotaReader).toBeUndefined();
  });

  it('ships Nexus Auto claiming only what every routed model shares, at the priciest one', async () => {
    const { upstreamModels } = await shipped();
    const auto = upstreamModels.find((model) => model.upstreamModelId === 'auto');

    expect(auto).toMatchObject({
      upstreamModelId: 'auto',
      name: 'Nexus Auto',
      capabilities: ['tools', 'reasoning'],
      contextSize: 512000,
      maxOutputTokens: 131072,
      inputPrice: 3,
      outputPrice: 15,
      cacheReadPrice: 0.3,
      cacheWritePrice: null,
    });
  });

  it('ships the five pinned Enterprise coding models at their Fireworks AI serverless prices', async () => {
    const { upstreamModels } = await shipped();
    const pinned = upstreamModels.filter((model) => model.upstreamModelId !== 'auto');

    expect(pinned.map((model) => model.upstreamModelId)).toEqual([
      'kimi-k3',
      'glm-5p3',
      'glm-5p3-flash',
      'deepseek-v4p1-flash',
      'minimax-m3',
    ]);
    expect(pinned.find((model) => model.upstreamModelId === 'glm-5p3')).toMatchObject({
      inputPrice: 1.4,
      outputPrice: 4.4,
      cacheReadPrice: 0.26,
      cacheWritePrice: null,
    });
  });
});
