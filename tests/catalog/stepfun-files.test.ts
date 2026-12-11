import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The StepFun Catalog file', () => {
  async function shipped() {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const provider = catalog.find((entry) => entry.slug === 'stepfun');
    if (!provider) throw new Error('the Catalog has no StepFun Provider');
    return provider;
  }

  it('ships an unverified Official Lab on the global API', async () => {
    const provider = await shipped();

    expect(provider).toMatchObject({
      name: 'StepFun',
      logo: 'stepfun',
      officialLab: true,
      verified: false,
      endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.stepfun.ai/v1' }],
      authStyle: 'bearer',
      modelsDevProviderId: 'stepfun-ai',
    });
  });

  it('ships the six text chat models and no audio ids', async () => {
    const ids = (await shipped()).upstreamModels.map((model) => model.upstreamModelId);

    expect(ids).toEqual([
      'step-5',
      'step-5-preview',
      'step-3.7-flash',
      'step-3.5-flash',
      'step-3.5-flash-2603',
      'step-1o-turbo-vision',
    ]);
    expect(ids.some((id) => id.includes('audio') || id.includes('tts') || id.includes('asr'))).toBe(
      false,
    );
  });

  it('keeps the reasoning capability though the trace field is not readable', async () => {
    const { upstreamModels } = await shipped();
    const step5 = upstreamModels.find((model) => model.upstreamModelId === 'step-5');

    expect(step5?.capabilities).toContain('reasoning');
  });

  it('charges no cache write on Step 5, whose cache-miss price includes it', async () => {
    const { upstreamModels } = await shipped();
    const byId = new Map(upstreamModels.map((model) => [model.upstreamModelId, model]));

    expect(byId.get('step-5')?.cacheWritePrice).toBe(0);
    expect(byId.get('step-5-preview')?.cacheWritePrice).toBe(0);
    expect(byId.get('step-3.7-flash')?.cacheWritePrice).toBeNull();
  });
});
