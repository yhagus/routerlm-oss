import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The CoralBricks Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'coralbricks');
    if (!provider) throw new Error('the Catalog has no CoralBricks Provider');
    return provider;
  }

  it('ships an unverified host, not an Official Lab', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'CoralBricks',
      logo: 'coralbricks',
      verified: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://inference.coralbricks.ai/v1',
        },
      ],
      authStyle: 'bearer',
      modelsDevProviderId: 'coralbricks',
    });
    expect(provider.officialLab).toBeUndefined();
  });

  it('ships five models under the bare ids its docs use', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toEqual([
      'deepseek-v4.1-flash-fast',
      'deepseek-v4.1-flash',
      'deepseek-v4.1-flash-value',
      'amazon-ergo-1.0-value',
      'deepseek-v4.1-flash-abliterated',
    ]);
    expect(ids.every((id) => !id.startsWith('coralbricks/'))).toBe(true);
  });

  it('sets cache write to zero, which the vendor states and its API reports', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.cacheWritePrice)).toEqual([0, 0, 0, 0, 0]);
  });

  it('dates the DeepSeek tiers on the checkpoint release, not the vendor’s serving date', async () => {
    const { upstreamModels } = await shipped();
    const deepseek = upstreamModels.filter((model) =>
      model.upstreamModelId.startsWith('deepseek-v4.1-flash'),
    );

    expect(deepseek.map((model) => model.releaseDate)).toEqual([
      '2026-10-17',
      '2026-10-17',
      '2026-10-17',
      '2026-10-17',
    ]);
  });

  it('leaves Ergo without vision', async () => {
    const { upstreamModels } = await shipped();
    const ergo = upstreamModels.find((model) => model.upstreamModelId === 'amazon-ergo-1.0-value');

    expect(ergo?.capabilities).not.toContain('vision');
    expect(ergo?.capabilities).toContain('tools');
  });
});
