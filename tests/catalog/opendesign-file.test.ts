import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The OpenDesign Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'opendesign');
    if (!provider) throw new Error('the Catalog has no opendesign Provider');
    return provider;
  }

  it('ships the subscription gateway, its Plans but no reader', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'OpenDesign',
      logo: 'opendesign',
      termsRisk: false,
      verified: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://amr-link.open-design.ai/v1',
        },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      plans: [
        { value: 'Free', name: 'Free' },
        { value: 'Go', name: 'Go' },
        { value: 'Go Plus', name: 'Go Plus' },
        { value: 'Go Pro', name: 'Go Pro' },
        { value: 'Go Max', name: 'Go Max' },
      ],
    });
    expect(provider.quirks).toEqual({});
    expect(provider.quotaReader).toBeUndefined();
    expect(provider.planReader).toBeUndefined();
    expect(provider.allowsNoPlan).toBeUndefined();
  });

  it('ships the Coding Plan models and no Top Model', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.upstreamModelId)).toEqual([
      'deepseek-v4.1-flash-eco',
      'deepseek-v4.1-flash',
      'deepseek-v4-flash',
      'deepseek-v4-flash-vision-exp',
      'deepseek-v4-pro',
      'minimax-m3.1-flash',
      'hy4',
      'glm-5.3-flash',
      'kimi-k2.7-code',
      'claude-haiku-5.5',
      'gpt-6-luna',
      'mimo-v2.6-flash',
      'mimo-v2.6-pro',
    ]);
  });

  it("prices the models at the list value OpenDesign's credits meter", async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.find((model) => model.upstreamModelId === 'gpt-6-luna')).toMatchObject({
      inputPrice: 0.015,
      outputPrice: 0.075,
      cacheReadPrice: 0.0015,
      contextSize: 1050000,
      maxOutputTokens: 128000,
    });
    expect(
      upstreamModels.find((model) => model.upstreamModelId === 'claude-haiku-5.5'),
    ).toMatchObject({
      inputPrice: 0.036,
      outputPrice: 0.18,
      cacheWritePrice: 0.045,
    });
    expect(
      upstreamModels.find((model) => model.upstreamModelId === 'deepseek-v4.1-flash-eco'),
    ).toMatchObject({
      inputPrice: 0.3,
      outputPrice: 1.2,
      cacheReadPrice: 0.006,
    });
  });
});
