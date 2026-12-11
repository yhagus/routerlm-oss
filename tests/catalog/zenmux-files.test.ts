import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The ZenMux Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'zenmux');
    if (!provider) throw new Error('the Catalog has no ZenMux Provider');
    return provider;
  }

  it('ships an unverified marketplace, not an Official Lab', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'ZenMux',
      logo: 'zenmux',
      verified: false,
      endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://zenmux.ai/api/v1' }],
      authStyle: 'bearer',
      modelsDevProviderId: 'zenmux',
      quirks: { usesMaxCompletionTokens: true },
    });
    expect(provider.officialLab).toBeUndefined();
  });

  it('ships the models both ZenMux and models.dev document', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels).toHaveLength(79);
    expect(upstreamModels.every((model) => model.capabilities.length > 0)).toBe(true);
  });

  it('leaves out Claude, whose reasoning signature the gateway cannot replay', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.some((id) => id.startsWith('anthropic/'))).toBe(false);
  });

  it('leaves out the ids models.dev lists but ZenMux does not serve', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).not.toContain('anthropic/claude-sonnet-4.5');
    expect(ids.some((id) => id.startsWith('volcengine/'))).toBe(false);
  });

  it('leaves out models whose answer is not text', async () => {
    const { upstreamModels } = await shipped();

    expect(
      upstreamModels.filter((model) => model.upstreamModelId.includes('grok-imagine')),
    ).toEqual([]);
    expect(upstreamModels.filter((model) => model.upstreamModelId.includes('voice'))).toEqual([]);
  });

  it('ships every id org-prefixed, as ZenMux serves them', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.every((model) => model.upstreamModelId.includes('/'))).toBe(true);
  });
});
