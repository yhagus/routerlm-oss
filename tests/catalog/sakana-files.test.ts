import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Sakana Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'sakana');
    if (!provider) throw new Error('the Catalog has no Sakana Provider');
    return provider;
  }

  it('ships an unverified Official Lab on bearer chat completions', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Sakana AI',
      logo: 'sakana',
      officialLab: true,
      verified: false,
      endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.sakana.ai/v1' }],
      authStyle: 'bearer',
      modelsDevProviderId: 'sakana',
    });
  });

  it('ships four models and leaves out the legacy versions and contact-sales id', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toEqual(['fugu', 'fugu-ultra', 'fugu-max', 'sakana-namazu']);
  });

  it('prices Fugu with the vendor numbers and no cache-write price', async () => {
    const { upstreamModels } = await shipped();
    const fugu = upstreamModels.find((model) => model.upstreamModelId === 'fugu');

    expect(fugu).toMatchObject({
      inputPrice: 5,
      outputPrice: 25,
      cacheReadPrice: 0.5,
      cacheWritePrice: null,
      contextSize: 1000000,
    });
  });

  it('gives Namazu its own output limit', async () => {
    const { upstreamModels } = await shipped();
    const namazu = upstreamModels.find((model) => model.upstreamModelId === 'sakana-namazu');

    expect(namazu).toMatchObject({ contextSize: 262144, maxOutputTokens: 65536 });
  });

  it('names the Fugu orchestration tokens Cost does not count', async () => {
    const { upstreamModels } = await shipped();
    const ultra = upstreamModels.find((model) => model.upstreamModelId === 'fugu-ultra');

    expect(ultra?.notes).toContain('Orchestration tokens');
  });
});
