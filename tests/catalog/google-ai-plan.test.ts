import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Google AI Plan Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'google-ai-plan');
    if (!provider) throw new Error('the Catalog has no google-ai-plan Provider');
    return provider;
  }

  it('ships the plan as a subscription Provider on the Interactions API', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Google AI Plan',
      endpoints: [
        {
          kind: 'chat',
          protocol: 'google-interactions',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        },
      ],
      authStyle: 'bearer',
      logo: 'google',
      credentialKinds: ['oauth-login'],
    });
    expect(provider.termsRisk).toBeUndefined();
    expect(provider.modelsDevProviderId).toBeUndefined();
    expect(provider.plans ?? []).toEqual([]);
    expect(provider.quotaReader).toBeUndefined();
    expect(provider.oauthLogin).toEqual({
      flow: 'google-ai-plan',
      clientId: '',
      clientSecret: '',
    });
  });

  it('carries only the four models the pilot opens, priced as their Gemini API list price', async () => {
    const { upstreamModels } = await shipped();

    expect(
      upstreamModels.map((model) => [
        model.upstreamModelId,
        model.inputPrice,
        model.outputPrice,
        model.cacheReadPrice,
      ]),
    ).toEqual([
      ['gemini-4-neon', 3, 15, 0.15],
      ['gemini-4-carbon', 2, 10, 0.1],
      ['gemini-4-hydrogen', 1.5, 7.5, 0.075],
      ['gemini-3.5-flash-lite', 0.3, 2.5, 0.03],
    ]);
    expect(upstreamModels.every((model) => model.capabilities.includes('tools'))).toBe(true);
    expect(upstreamModels.every((model) => model.capabilities.includes('structured-output'))).toBe(
      false,
    );
  });

  it('drops the decoding parameters its generation config does not take', async () => {
    const { quirks } = await shipped();

    expect(quirks.droppedParameters).toEqual(['temperature', 'top_p']);
  });
});
