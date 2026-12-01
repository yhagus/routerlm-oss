import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Fireworks AI Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'fireworks-ai');
    if (!provider) throw new Error('the Catalog has no fireworks-ai Provider');
    return provider;
  }

  it('ships pay-as-you-go Fireworks AI verified on one bearer-key chat completions endpoint', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Fireworks AI',
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.fireworks.ai/inference/v1' },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      termsRisk: false,
      quirks: { acceptsPromptCacheKey: true },
    });
    expect(provider.verified).toBeUndefined();
    expect(provider.plans).toBeUndefined();
  });

  it("prices a serverless model at Fireworks' Standard rate, with no cache write fee", async () => {
    const { upstreamModels } = await shipped();
    const glm = upstreamModels.find(
      (model) => model.upstreamModelId === 'accounts/fireworks/models/glm-5p3',
    );

    expect(glm).toMatchObject({
      inputPrice: 1.4,
      outputPrice: 4.4,
      cacheReadPrice: 0.26,
      cacheWritePrice: null,
    });
  });

  it('leaves out the routers, whose tiers the gateway does not model', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.filter((id) => !id.startsWith('accounts/fireworks/models/'))).toEqual([]);
  });
});
