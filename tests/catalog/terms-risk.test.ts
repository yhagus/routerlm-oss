import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';

describe('The Terms Risk flag in the shipped Catalog', () => {
  it('flags FreePi, Kimi Code, OpenAI Codex, Perch AI and WorkBuddy and no other Provider', async () => {
    const catalog = await loadCatalog(CATALOG_DIRECTORY);

    const flagged = catalog.filter((entry) => entry.termsRisk).map((entry) => entry.slug);

    expect(flagged.sort()).toEqual(['freepi', 'kimi-code', 'openai-codex', 'perch', 'workbuddy']);
  });
});
