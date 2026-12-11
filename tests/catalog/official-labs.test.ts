import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

const OFFICIAL_LABS = [
  'alibaba-model-studio-intl',
  'anthropic',
  'byteplus',
  'deepseek',
  'google-gemini',
  'meta-ai',
  'minimax-api',
  'mistral',
  'moonshot',
  'nvidia',
  'openai',
  'sakana',
  'stepfun',
  'tencent-tokenhub-intl',
  'xai',
  'xiaomi-mimo',
  'zai',
];

describe('Official Labs in the shipped Catalog', () => {
  it('flags exactly the seventeen AI lab APIs', async () => {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);

    const flagged = catalog
      .filter((provider) => provider.officialLab === true)
      .map((provider) => provider.slug)
      .sort();

    expect(flagged).toEqual([...OFFICIAL_LABS].sort());
  });

  it('flags only pay-as-you-go APIs, never a subscription plan', async () => {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);

    const flagged = catalog.filter((provider) => provider.officialLab === true);
    const withPlans = flagged
      .filter(
        (provider) =>
          provider.plans !== undefined ||
          provider.oauthLogin !== undefined ||
          provider.termsRisk === true,
      )
      .map((provider) => provider.slug);

    expect(withPlans).toEqual([]);
  });

  it('leaves every subscription plan and pure marketplace unflagged', async () => {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const bySlug = new Map(catalog.map((provider) => [provider.slug, provider]));

    const unflagged = [
      'alibaba-token-plan',
      'amazon-bedrock',
      'coralbricks',
      'google-ai-plan',
      'kimi-code',
      'minimax-m-plan',
      'nous-research',
      'openai-codex',
      'refuseless',
      'tencent-tokenhub-token-plan',
      'xiaomi-mimo-token-plan',
      'zai-coding-plan',
      'zenmux',
    ];

    expect(unflagged.map((slug) => bySlug.get(slug)?.officialLab ?? false)).toEqual(
      unflagged.map(() => false),
    );
  });
});
