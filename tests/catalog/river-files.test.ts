import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The River Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'river');
    if (!provider) throw new Error('the Catalog has no river Provider');
    return provider;
  }

  it('ships verified River on bearer-key chat completions and Responses endpoints', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'River',
      logo: 'river',
      verified: true,
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.river.ai/v1' },
        { kind: 'chat', protocol: 'openai-responses', baseUrl: 'https://api.river.ai/v1' },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      quirks: {},
    });
    expect(provider.termsRisk).toBeUndefined();
    expect(provider.modelsDevProviderId).toBeUndefined();
    expect(provider.plans).toBeUndefined();
  });

  it('ships the eight published inference models with River prices and no cache write fee', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.map((model) => model.upstreamModelId)).toEqual([
      'moonshotai/Kimi-K3.1-Pro',
      'moonshotai/Kimi-K3',
      'deepseek-ai/DeepSeek-V4.1-Flash-1017',
      'deepseek-ai/DeepSeek-V4.1-Flash',
      'nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4',
      'zai-org/GLM-5.3-Flash',
      'Qwen/Qwen3.8-27B-FP8',
      'GLM-5.3',
    ]);

    const glm = upstreamModels.find((model) => model.upstreamModelId === 'GLM-5.3');
    expect(glm).toMatchObject({
      inputPrice: 1.12,
      outputPrice: 3.52,
      cacheReadPrice: 0.13,
      cacheWritePrice: null,
      capabilities: ['tools', 'reasoning', 'structured-output'],
    });
  });

  it('serves every model over both endpoints', async () => {
    const { upstreamModels } = await shipped();

    for (const model of upstreamModels) {
      expect(model.protocols).toEqual(['openai-chat', 'openai-responses']);
    }
  });

  it('leaves out Qwen3.5-9B, which River documents on its training-and-sampling lane', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).not.toContain('Qwen/Qwen3.5-9B');
  });
});
