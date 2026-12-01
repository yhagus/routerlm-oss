import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

const HOST = 'https://openrouter.ai/api';

describe('The OpenRouter Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'openrouter');
    if (!provider) throw new Error('the Catalog has no openrouter Provider');
    return provider;
  }

  async function shippedModel(upstreamModelId: string) {
    const { upstreamModels } = await shipped();
    return upstreamModels.find((model) => model.upstreamModelId === upstreamModelId);
  }

  it('ships pay-as-you-go OpenRouter verified on three bearer-key chat endpoints', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'OpenRouter',
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: `${HOST}/v1` },
        { kind: 'chat', protocol: 'anthropic-messages', baseUrl: HOST },
        { kind: 'chat', protocol: 'openai-responses', baseUrl: `${HOST}/v1` },
      ],
      authStyle: 'bearer',
      credentialKinds: ['api-key'],
      termsRisk: false,
      quirks: {},
      modelsDevProviderId: 'openrouter',
    });
    expect(provider.verified).toBeUndefined();
    expect(provider.plans).toBeUndefined();
  });

  it("sends Claude models on Anthropic Messages, OpenAI's own GPT models on Responses and the rest on chat completions", async () => {
    const claude = await shippedModel('anthropic/claude-opus-5.5');
    const gpt = await shippedModel('openai/gpt-6.2-astra');
    const gptOss = await shippedModel('openai/gpt-oss-120b');
    const glm = await shippedModel('z-ai/glm-5.1');

    expect([claude?.protocols, gpt?.protocols, gptOss?.protocols, glm?.protocols]).toEqual([
      ['anthropic-messages', 'openai-chat'],
      ['openai-responses', 'openai-chat'],
      [],
      [],
    ]);
  });

  it("prices a model at OpenRouter's listed per-token price", async () => {
    const opus = await shippedModel('anthropic/claude-opus-5.5');

    expect(opus).toMatchObject({
      inputPrice: 4,
      outputPrice: 20,
      cacheReadPrice: 0.2,
      cacheWritePrice: 5,
    });
  });

  it('leaves out the routers, aliases, free and batch variants and non-text models', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).not.toContain('openrouter/auto');
    expect(ids).not.toContain('~anthropic/claude-opus-latest');
    expect(ids).not.toContain('google/gemma-4-31b-it:free');
    expect(ids).not.toContain('anthropic/claude-fable-5.2:batch');
    expect(ids).not.toContain('google/gemini-3-pro-image');
  });
});
