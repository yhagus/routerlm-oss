import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Refuseless Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'refuseless');
    if (!provider) throw new Error('the Catalog has no Refuseless Provider');
    return provider;
  }

  it('ships an unverified host, not an Official Lab', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Refuseless',
      logo: 'refuseless',
      verified: false,
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.refuseless.com/v1' },
      ],
      authStyle: 'bearer',
      modelsDevProviderId: 'refuseless',
      quirks: {},
    });
    expect(provider.officialLab).toBeUndefined();
  });

  it('ships the ten models the API serves, not the nine in its docs', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toHaveLength(10);
    expect(ids).toContain('qwen4-35b');
    expect(ids).toContain('qwen4-35b-abliterated');
    expect(ids).not.toContain('gemma-4-26b-storyteller');
  });

  it('marks every model as reasoning, since Refuseless thinks by default', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.every((model) => model.capabilities.includes('reasoning'))).toBe(true);
  });

  it('inherits a release date where Refuseless publishes none', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('kimi-k3.1-pro')?.releaseDate).toBe('2026-10-23');
    expect(byId.get('kimi-k3.1-pro-abliterated')?.releaseDate).toBe('2026-10-23');
    expect(byId.get('deepseek-v4.1-flash-abliterated-fast')?.releaseDate).toBe('2026-10-17');
  });

  it('prices the reseller rates, not the upstream list prices', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('deepseek-v4.1-flash-fast')).toMatchObject({
      inputPrice: 0.01,
      outputPrice: 0.08,
      cacheReadPrice: 0.002,
    });
  });

  it('leaves tools off the models whose tool support is unpublished', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('qwen4-35b')?.capabilities).not.toContain('tools');
    expect(byId.get('kimi-k3.1-pro')?.capabilities).not.toContain('tools');
    expect(byId.get('minimax-m3.1-flash')?.capabilities).toContain('tools');
  });
});
