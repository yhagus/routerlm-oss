import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Fireworks Nexus Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'fireworks-nexus');
    if (!provider) throw new Error('the Catalog has no fireworks-nexus Provider');
    return provider;
  }

  it('ships Fireworks Nexus unverified on three global bearer-key endpoints with the Pro and Team Plans', async () => {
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
      verified: false,
      quirks: {},
      plans: [
        { value: 'Pro', name: 'Pro' },
        { value: 'Team', name: 'Team' },
      ],
    });
    expect(provider.quotaReader).toBeUndefined();
  });

  it('ships only Nexus Auto, claiming what every model it routes to shares, at the priciest one', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels).toHaveLength(1);
    expect(upstreamModels[0]).toMatchObject({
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
});
