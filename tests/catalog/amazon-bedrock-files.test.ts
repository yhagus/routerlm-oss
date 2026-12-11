import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Amazon Bedrock Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'amazon-bedrock');
    if (!provider) throw new Error('the Catalog has no Amazon Bedrock Provider');
    return provider;
  }

  it('ships one unverified bearer-key Provider on the OpenAI-compatible endpoints in us-east-1', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Amazon Bedrock',
      logo: 'bedrock',
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1',
        },
        {
          kind: 'chat',
          protocol: 'openai-responses',
          baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1',
        },
      ],
      authStyle: 'bearer',
      termsRisk: false,
      verified: false,
      credentialKinds: ['api-key'],
      serviceTierValues: { fast: 'priority', flex: 'flex' },
      modelsDevProviderId: 'amazon-bedrock',
      quirks: {},
    });
    expect(provider.oauthLogin).toBeUndefined();
    expect(provider.plans).toBeUndefined();
    expect(provider.pricingWindows).toBeUndefined();
  });

  it('names each model once, on the Global profile where AWS offers one, and only Claude-free models', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => !id.includes('anthropic.'))).toBe(true);
    expect(ids).toContain('global.openai.gpt-6-sol');
    expect(ids).toContain('global.moonshotai.kimi-k3');
    expect(ids).toContain('openai.gpt-oss-120b-1:0');
    expect(ids).toContain('us.openai.gpt-5.4');
  });

  it('ships the Chat Completions and Responses models with their card limits and models.dev prices', async () => {
    const { upstreamModels } = await shipped();
    const byId = Object.fromEntries(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId['global.openai.gpt-6-sol']).toMatchObject({
      name: 'GPT-6 Sol',
      protocols: ['openai-chat', 'openai-responses'],
      capabilities: ['vision', 'tools', 'reasoning', 'structured-output'],
      contextSize: 1050000,
      maxOutputTokens: 128000,
      inputPrice: 2,
      outputPrice: 10,
      cacheReadPrice: 0.2,
      cacheWritePrice: 2.5,
    });
    expect(byId['openai.gpt-oss-120b-1:0']).toMatchObject({
      contextSize: 128000,
      maxOutputTokens: 16000,
      inputPrice: 0.15,
    });
    expect(byId['openai.gpt-oss-120b-1:0']?.protocols).toBeUndefined();
  });

  it('prices Priority at the published +75% and Flex at the published −50% of the models that list them', async () => {
    const { upstreamModels } = await shipped();
    const byId = Object.fromEntries(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId['deepseek.v3.2']?.serviceTiers).toEqual(['fast', 'flex']);
    expect(byId['deepseek.v3.2']?.tierPrices).toEqual({
      fast: { inputPrice: 1.085, outputPrice: 3.2375 },
      flex: { inputPrice: 0.31, outputPrice: 0.925 },
    });
    expect(byId['global.openai.gpt-6-sol']?.serviceTiers).toBeUndefined();
    expect(byId['global.openai.gpt-6-sol']?.tierPrices).toBeUndefined();
  });

  it('leaves out the Legacy models, the Daybreak aliases, the Claude-only and Converse-only models', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).not.toContain('deepseek.v3-v1:0');
    expect(ids).not.toContain('google.gemma-3-12b-it');
    expect(ids).not.toContain('us.openai.gpt-6.2-sol');
    expect(ids).not.toContain('global.openai.gpt-daybreak-blue-latest');
    expect(ids).not.toContain('amazon.nova-pro-v1:0');
    expect(ids).not.toContain('meta.llama4-maverick-17b-instruct-v1:0');
  });
});
