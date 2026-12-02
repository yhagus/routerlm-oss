import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

const HOST = 'https://api.vibeways.dev';

describe('The Vibe Ways Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'vibe-ways');
    if (!provider) throw new Error('the Catalog has no vibe-ways Provider');
    return provider;
  }

  async function shippedModel(upstreamModelId: string) {
    const { upstreamModels } = await shipped();
    return upstreamModels.find((model) => model.upstreamModelId === upstreamModelId);
  }

  it('ships pay-as-you-go Vibe Ways unverified on three bearer-key chat endpoints', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Vibe Ways',
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: `${HOST}/v1` },
        { kind: 'chat', protocol: 'anthropic-messages', baseUrl: HOST },
        { kind: 'chat', protocol: 'openai-responses', baseUrl: `${HOST}/v1` },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      termsRisk: false,
      verified: false,
      quirks: { exhaustedErrorCodes: ['insufficient_balance'] },
    });
    expect(provider.plans).toBeUndefined();
    expect(provider.quotaReader).toBeUndefined();
    expect(provider.modelsDevProviderId).toBeUndefined();
  });

  it('serves both live models on every Protocol, so a client keeps its own wire format', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.protocols)).toEqual([
      ['openai-chat', 'anthropic-messages', 'openai-responses'],
      ['openai-chat', 'anthropic-messages', 'openai-responses'],
    ]);
  });

  it("prices each model at Vibe Ways' live platform price, below the official one", async () => {
    expect(await shippedModel('deepseek-v4.1-flash-1017')).toMatchObject({
      inputPrice: 0.0175,
      outputPrice: 0.035,
      cacheReadPrice: 0.00175,
      cacheWritePrice: null,
    });
    expect(await shippedModel('glm-5.3-flash')).toMatchObject({
      inputPrice: 0.011952,
      outputPrice: 0.041831,
      cacheReadPrice: 0.003,
      cacheWritePrice: null,
    });
  });

  it('takes the limits and capabilities Vibe Ways lists, which have no structured output', async () => {
    expect(await shippedModel('deepseek-v4.1-flash-1017')).toMatchObject({
      contextSize: 1_048_576,
      maxOutputTokens: 384_000,
      capabilities: ['vision', 'tools', 'reasoning'],
    });
    expect(await shippedModel('glm-5.3-flash')).toMatchObject({
      contextSize: 1_048_576,
      maxOutputTokens: 64_000,
      capabilities: ['vision', 'tools', 'reasoning'],
    });
  });

  it('ships only the live platform models, leaving out the seller prefixes and the free tier', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.upstreamModelId)).toEqual([
      'deepseek-v4.1-flash-1017',
      'glm-5.3-flash',
    ]);
  });
});
