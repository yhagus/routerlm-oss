import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Mistral Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'mistral');
    if (!provider) throw new Error('the Catalog has no Mistral Provider');
    return provider;
  }

  it('ships an unverified Official Lab on the OpenAI-format endpoint', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Mistral AI',
      logo: 'mistral',
      officialLab: true,
      verified: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://api.mistral.ai/openai/v1',
        },
      ],
      authStyle: 'bearer',
      modelsDevProviderId: 'mistral',
      quirks: {},
    });
  });

  it('ships ten models: six Mistral and four served for other labs', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toHaveLength(10);
    expect(ids).toEqual(
      expect.arrayContaining([
        'mistral-large-4',
        'mistral-small-2603',
        'ministral-14b-latest',
        'ministral-8b-latest',
        'ministral-3b-2512',
        'mistral-7b',
        'zai-glm-5-3',
        'zai-glm-5-3-flash',
        'zai-glm-5-4',
        'deepseek-v4-1-flash-1017',
      ]),
    );
  });

  it('leaves the reasoning capability off every model', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.filter((model) => model.capabilities.includes('reasoning'))).toEqual([]);
  });

  it('leaves out Magistral, whose thinking chunk list the parser cannot read', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.some((id) => id.includes('magistral'))).toBe(false);
  });

  it('leaves out the deprecated models and Voxtral', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.some((id) => id.includes('codestral'))).toBe(false);
    expect(ids.some((id) => id.includes('voxtral'))).toBe(false);
    expect(ids).not.toContain('mistral-large-2512');
    expect(ids).not.toContain('mistral-medium-3-5');
  });

  it('records no cache-read price where Mistral publishes none', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('mistral-large-4')?.cacheReadPrice).toBe(0.07);
    expect(byId.get('mistral-small-2603')?.cacheReadPrice).toBeNull();
  });
});
