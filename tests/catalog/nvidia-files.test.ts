import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The NVIDIA Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'nvidia');
    if (!provider) throw new Error('the Catalog has no NVIDIA Provider');
    return provider;
  }

  it('ships an unverified Official Lab on the hosted NIM API', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'NVIDIA',
      logo: 'nvidia',
      officialLab: true,
      verified: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://integrate.api.nvidia.com/v1',
        },
      ],
      authStyle: 'bearer',
      modelsDevProviderId: 'nvidia',
    });
  });

  it('carries no price, because the hosted API is a free trial tier', async () => {
    const { upstreamModels } = await shipped();
    const priced = upstreamModels.filter(
      (model) =>
        model.inputPrice !== null ||
        model.outputPrice !== null ||
        model.cacheReadPrice !== null ||
        model.cacheWritePrice !== null,
    );

    expect(priced).toEqual([]);
  });

  it('ships only models with a published release date', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(
      upstreamModels.every(
        (model) => model.releaseDate !== null && /^\d{4}-\d{2}-\d{2}$/.test(model.releaseDate),
      ),
    ).toBe(true);
    expect(ids).not.toContain('google/google-paligemma');
    expect(ids).not.toContain('nvidia/llama-3.1-nemoguard-8b-topic-control');
  });

  it('ships Nemotron beside the other labs NVIDIA hosts', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.filter((id) => id.startsWith('nvidia/')).length).toBeGreaterThan(0);
    expect(ids).toEqual(
      expect.arrayContaining([
        'nvidia/nemotron-3-ultra-550b-a55b',
        'mistralai/mistral-large-4-1t-a52b',
        'moonshotai/kimi-k3.1-pro',
        'z-ai/glm-5.3-flash',
      ]),
    );
  });

  it('keeps the publisher prefix in every model id', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.every((model) => model.upstreamModelId.includes('/'))).toBe(true);
  });
});
