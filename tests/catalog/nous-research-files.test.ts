import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Nous Research Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'nous-research');
    if (!provider) throw new Error('the Catalog has no Nous Research Provider');
    return provider;
  }

  it('ships an unverified aggregator that is not an Official Lab', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'Nous Research',
      logo: 'nousresearch',
      verified: false,
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-chat',
          baseUrl: 'https://inference-api.nousresearch.com/v1',
        },
      ],
      authStyle: 'bearer',
      quirks: {},
    });
    expect(provider.officialLab).toBeUndefined();
  });

  it('lists no Plans, because the Free tier is coverage and the rest are credits', async () => {
    const provider = await shipped();

    expect(provider.plans).toBeUndefined();
    expect(provider.allowsNoPlan).toBeUndefined();
  });

  it('ships no Hermes id, because the API retires every one of them', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.filter((id) => /hermes/i.test(id))).toEqual([]);
    expect(ids.filter((id) => /nous/i.test(id))).toEqual([]);
  });

  it('ships only text-answer models, with a date and a price on each', async () => {
    const { upstreamModels } = await shipped();

    expect(upstreamModels.length).toBeGreaterThan(250);
    expect(
      upstreamModels.every(
        (model) => model.releaseDate !== null && /^\d{4}-\d{2}-\d{2}$/.test(model.releaseDate),
      ),
    ).toBe(true);
    expect(upstreamModels.every((model) => model.inputPrice !== null)).toBe(true);
    expect(upstreamModels.every((model) => model.outputPrice !== null)).toBe(true);
  });

  it('leaves out the :tee duplicates, the aliases and the audio-only models', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids.some((id) => id.endsWith(':tee'))).toBe(false);
    expect(ids.some((id) => id.startsWith('~'))).toBe(false);
    expect(ids.some((id) => id.includes(':batch'))).toBe(false);
    expect(ids).not.toContain('x-ai/grok-voice-stt-1.0');
    expect(ids.every((id) => id.includes('/'))).toBe(true);
  });

  it('converts the published per-token prices to per-million', async () => {
    const { upstreamModels } = await shipped();
    const deepseek = upstreamModels.find(
      (model) => model.upstreamModelId === 'deepseek/deepseek-v4.1-flash-1017',
    );

    expect(deepseek).toMatchObject({ inputPrice: 0.135, outputPrice: 0.54 });
  });
});
