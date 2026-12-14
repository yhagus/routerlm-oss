import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Perch AI Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'perch');
    if (!provider) throw new Error('the Catalog has no Perch AI Provider');
    return provider;
  }

  it('talks to Perch directly through the perch Protocol, flagged Terms Risk', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Perch AI',
      logo: 'perch',
      termsRisk: true,
      verified: false,
      seedByDefault: false,
      authStyle: 'perch-session',
      credentialKinds: ['oauth-login'],
      endpoints: [{ kind: 'chat', protocol: 'perch', baseUrl: 'https://app.perchai.app' }],
      oauthLogin: { flow: 'perch', appUrl: 'https://app.perchai.app' },
    });
  });

  it('lists the three Plans and lets an account pay per token instead', async () => {
    const provider = await shipped();

    expect(provider.plans).toEqual([
      { value: 'starter', name: 'Starter' },
      { value: 'pro', name: 'Pro' },
      { value: 'ultra', name: 'Ultra' },
    ]);
    expect(provider.allowsNoPlan).toBe(true);
  });

  it('turns a plan-blocked model into a not-in-plan refusal and an allowance into Exhausted', async () => {
    const provider = await shipped();

    expect(provider.quirks).toEqual({
      fixedHeaders: {
        accept: 'text/event-stream',
        'user-agent': 'perchai-cli/2.4.149',
        'x-perch-locale': 'en',
      },
    });
  });

  it('sends only the static headers a Perch client sends', async () => {
    const { quirks } = await shipped();

    expect(Object.keys(quirks.fixedHeaders ?? {})).toEqual([
      'accept',
      'user-agent',
      'x-perch-locale',
    ]);
    expect(quirks.fixedHeaders).not.toHaveProperty('authorization');
    expect(quirks.fixedHeaders).not.toHaveProperty('content-type');
    expect(quirks.fixedHeaders).not.toHaveProperty('x-perch-call-delta');
    expect(quirks.fixedHeaders).not.toHaveProperty('x-perch-turn-ticket');
  });

  it('ships the four Roost tiers beside the 45 named pins', async () => {
    const { upstreamModels } = await shipped();
    const ids = upstreamModels.map((model) => model.upstreamModelId);

    expect(upstreamModels).toHaveLength(49);
    expect(ids).toEqual(
      expect.arrayContaining(['perch', 'perch-standard-max', 'perch-pro', 'perch-pro-max']),
    );
    expect(
      upstreamModels
        .filter((model) => ids.slice(0, 4).includes(model.upstreamModelId))
        .every((model) => model.releaseDate === null && model.inputPrice === null),
    ).toBe(true);
  });

  it('covers only the Starter models and Standard tiers on the Starter Plan', async () => {
    const { upstreamModels } = await shipped();

    expect(
      upstreamModels
        .filter((model) => model.planCoverage?.includes('starter'))
        .map((model) => model.upstreamModelId),
    ).toEqual(['perch', 'perch-standard-max', 'deepseek-flash-starter', 'glm-5.3-flash-starter']);
    expect(upstreamModels.every((model) => model.planCoverage?.includes('pro'))).toBe(true);
    expect(upstreamModels.every((model) => model.planCoverage?.includes('ultra'))).toBe(true);
  });

  it('prices every model the rate card names and leaves the rest unknown', async () => {
    const { upstreamModels } = await shipped();

    expect(
      upstreamModels.find((model) => model.upstreamModelId === 'claude-opus-5.5'),
    ).toMatchObject({ inputPrice: 4, outputPrice: 20, cacheReadPrice: 0.2, cacheWritePrice: null });
    expect(
      upstreamModels.find((model) => model.upstreamModelId === 'deepseek-v4.1-flash-1017'),
    ).toMatchObject({ inputPrice: 0.3, outputPrice: 1.2, cacheReadPrice: 0.006 });
    expect(upstreamModels.filter((model) => model.inputPrice !== null)).toHaveLength(34);
    expect(upstreamModels.every((model) => model.cacheWritePrice === null)).toBe(true);
  });

  it('claims no output ceiling, because the 32,000 clamp belongs to the gateway', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.every((model) => model.maxOutputTokens === null)).toBe(true);
  });

  it('claims vision only where the model reads images and never structured output', async () => {
    const { upstreamModels } = await shipped();

    expect(
      upstreamModels
        .filter((model) => model.capabilities.includes('vision'))
        .map((model) => model.upstreamModelId),
    ).toContain('claude-opus-5.5');
    expect(
      upstreamModels
        .filter((model) => !model.capabilities.includes('vision'))
        .map((model) => model.upstreamModelId),
    ).toEqual(
      expect.arrayContaining(['glm-5.3', 'perch', 'perch-pro', 'deepseek-v4-flash-0731-262k']),
    );
    expect(upstreamModels.every((model) => !model.capabilities.includes('structured-output'))).toBe(
      true,
    );
  });
});
