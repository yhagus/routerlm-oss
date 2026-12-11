import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The xAI Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'xai');
    if (!provider) throw new Error('the Catalog has no xAI Provider');
    return provider;
  }

  it('ships an unverified Official Lab on bearer chat completions', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'xAI',
      logo: 'xai',
      officialLab: true,
      verified: false,
      endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.x.ai/v1' }],
      authStyle: 'bearer',
      modelsDevProviderId: 'xai',
    });
    expect(provider.plans).toBeUndefined();
  });

  it('sends the output limit as max_completion_tokens', async () => {
    const { quirks } = await shipped();

    expect(quirks).toEqual({ usesMaxCompletionTokens: true });
  });

  it('ships the seven Grok chat models and no Imagine image or video ids', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toEqual([
      'grok-4.7',
      'grok-4.6',
      'grok-4.5',
      'grok-4.3',
      'grok-4.20-0309-reasoning',
      'grok-4.20-0309-non-reasoning',
      'grok-4.20-multi-agent-0309',
    ]);
    expect(ids.some((id) => id.includes('imagine'))).toBe(false);
  });

  it('leaves the output limit unset where xAI publishes none', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('grok-4.7')?.maxOutputTokens).toBeNull();
    expect(byId.get('grok-4.5')?.maxOutputTokens).toBeNull();
    expect(byId.get('grok-4.3')?.maxOutputTokens).toBe(30000);
  });

  it('prices Grok 4.7 at the base tier with no cache-write price', async () => {
    const { upstreamModels } = await shipped();
    const grok = upstreamModels.find((model) => model.upstreamModelId === 'grok-4.7');

    expect(grok).toMatchObject({
      inputPrice: 2,
      outputPrice: 6,
      cacheReadPrice: 0.5,
      cacheWritePrice: null,
      contextSize: 500000,
    });
  });

  it('ships the multi-agent model with tools, which the vendor documents', async () => {
    const { upstreamModels } = await shipped();
    const multiAgent = upstreamModels.find(
      (model) => model.upstreamModelId === 'grok-4.20-multi-agent-0309',
    );

    expect(multiAgent?.capabilities).toContain('tools');
  });
});
