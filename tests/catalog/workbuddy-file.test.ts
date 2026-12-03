import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The WorkBuddy Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'workbuddy');
    if (!provider) throw new Error('the Catalog has no WorkBuddy Provider');
    return provider;
  }

  it('ships the global WorkBuddy chat host, flagged as Terms Risk', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'WorkBuddy',
      logo: 'workbuddy',
      endpoints: [
        { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://www.workbuddy.ai/v2' },
      ],
      authStyle: 'bearer',
      termsRisk: true,
      credentialKinds: ['api-key'],
      quotaReader: 'workbuddy',
      plans: [
        { value: 'free', name: 'Free' },
        { value: 'pro', name: 'Pro' },
      ],
      quirks: {
        alwaysStreams: true,
        alwaysSendsSystem: true,
        reasoningContentInHistory: 'tool-call-turns',
        exhaustedErrorCodes: [14018, 402],
        notInPlanErrorCodes: [11158],
      },
    });
    expect(provider.allowsNoPlan).toBeUndefined();
    expect(provider.oauthLogin).toBeUndefined();
  });

  it('ships the chat models under their upstream names, without the gateway prefix', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toContain('hy4flash-free');
    expect(ids).toContain('deepseek-v4.1-flash');
    expect(ids).toContain('deepseek-v4.1-flash-sg');
    expect(ids.every((id) => !id.includes(':'))).toBe(true);
  });

  it('prices only the models the upstream charges no credits for', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.find((model) => model.upstreamModelId === 'hy4flash-free')).toMatchObject(
      { inputPrice: 0, outputPrice: 0, cacheReadPrice: 0, cacheWritePrice: 0 },
    );
    expect(
      upstreamModels.find((model) => model.upstreamModelId === 'deepseek-v4.1-flash'),
    ).toMatchObject({ inputPrice: 0, outputPrice: 0 });
    expect(upstreamModels.find((model) => model.upstreamModelId === 'gpt-6.2-astra')).toMatchObject(
      { inputPrice: null, outputPrice: null, cacheReadPrice: null },
    );
  });

  it('covers the Pro Only models with the Pro plan and leaves every other model unknown', async () => {
    const { upstreamModels } = await shipped();
    const proOnly = [
      'gemini-3.8-flash',
      'gemini-4-argon',
      'gemini-4-hydrogen',
      'gpt-5.6-luna',
      'gpt-5.6-sol',
      'gpt-5.6-terra',
      'gpt-6-astra',
      'gpt-6-luna',
      'gpt-6-sol',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
      'gpt-6.2-astra',
      'gpt-6.2-sol',
      'grok-4.7',
      'kimi-k3.1-pro',
      'kimi-k3.1-pro-highspeed',
    ];

    expect(upstreamModels.find((model) => model.upstreamModelId === 'glm-5.3')?.planCoverage).toBe(
      undefined,
    );
    expect(
      upstreamModels
        .filter((model) => model.planCoverage !== undefined)
        .map((model) => model.upstreamModelId)
        .sort(),
    ).toEqual(proOnly);
    expect(
      upstreamModels
        .filter((model) => model.planCoverage !== undefined)
        .every((model) => model.planCoverage?.join() === 'pro'),
    ).toBe(true);
  });

  it('leaves out the media models, which have no endpoint', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).not.toContain('hy-image-3.5');
    expect(ids).not.toContain('kling-video-v3');
    expect(upstreamModels.every((model) => (model.kind ?? 'chat') === 'chat')).toBe(true);
  });
});
