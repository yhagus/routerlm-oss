import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The BytePlus Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'byteplus');
    if (!provider) throw new Error('the Catalog has no byteplus Provider');
    return provider;
  }

  it('ships unverified BytePlus on its three chat Protocols without a Terms Risk flag', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'BytePlus',
      logo: 'byteplus',
      verified: false,
      termsRisk: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3',
        },
        {
          kind: 'chat',
          protocol: 'openai-responses',
          baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3',
        },
        {
          kind: 'chat',
          protocol: 'anthropic-messages',
          baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/compatible/v1',
        },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      modelsDevProviderId: 'byteplus',
      quirks: { acceptsPromptCacheKey: true },
      serviceTierValues: { fast: 'fast', flex: 'flex' },
    });
    expect(provider.plans).toBeUndefined();
    expect(provider.planReader).toBeUndefined();
  });

  it('ships the fifteen published pay-per-token chat models', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.upstreamModelId)).toEqual([
      'dola-seed-2-1-turbo-260628',
      'seed-2-0-lite-260428',
      'seed-2-0-mini-260428',
      'seed-2-0-pro-260328',
      'seed-2-0-code-preview-260328',
      'deepseek-v4-1-flash-economy-261017',
      'deepseek-v4-1-flash-261017',
      'deepseek-v4-1-flash-260910',
      'deepseek-v4-pro-ga-260813',
      'deepseek-v4-flash-ga-260731',
      'deepseek-v4-pro-260425',
      'deepseek-v4-flash-260425',
      'glm-5-4-261123',
      'glm-5-3-flash-260828',
      'glm-5-2-260617',
    ]);
  });

  it('leaves every model on its Provider default Protocol and books no cache write fee', async () => {
    const { upstreamModels } = await shipped();

    for (const model of upstreamModels) {
      expect(model.protocols).toBeUndefined();
      expect(model.cacheWritePrice).toBeNull();
    }
  });

  it('holds the peak price and the off-peak window for DeepSeek V4.1 Flash', async () => {
    const { upstreamModels } = await shipped();
    const flash = upstreamModels.find(
      (model) => model.upstreamModelId === 'deepseek-v4-1-flash-261017',
    );

    expect(flash).toMatchObject({
      inputPrice: 0.3,
      outputPrice: 1.2,
      cacheReadPrice: 0.006,
      windowPrices: [
        {
          pricingWindow: 'BytePlus Off-Peak',
          inputPrice: 0.15,
          outputPrice: 0.6,
          cacheReadPrice: 0.003,
        },
      ],
    });
  });

  it('prices the Fast and Flex tiers where BytePlus publishes them', async () => {
    const { upstreamModels } = await shipped();
    const lite = upstreamModels.find((model) => model.upstreamModelId === 'seed-2-0-lite-260428');
    const turbo = upstreamModels.find(
      (model) => model.upstreamModelId === 'dola-seed-2-1-turbo-260628',
    );

    expect(lite).toMatchObject({
      serviceTiers: ['fast'],
      tierPrices: { fast: { inputPrice: 0.5, outputPrice: 4, cacheReadPrice: 0.1 } },
    });
    expect(turbo).toMatchObject({
      serviceTiers: ['flex'],
      tierPrices: { flex: { inputPrice: 0.25, outputPrice: 1.25, cacheReadPrice: 0.1 } },
    });
  });

  it('ships GLM-5.4 from BytePlus and leaves out gpt-oss-120b', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toContain('glm-5-4-261123');
    expect(ids).not.toContain('gpt-oss-120b');
  });
});
