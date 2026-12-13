import { CommandBus } from '@nestjs/cqrs';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { CatalogSeedModule } from '@/catalog/catalog-seed.module';
import { SeedCatalogCommand } from '@/catalog/commands/impl/seed-catalog.command';
import { CATALOG_DIRECTORY, loadCatalog } from '@/catalog/models/load-catalog';
import type { CatalogProvider } from '@/catalog/schemas/catalog.schema';
import type { Database } from '@/db/schemas/relations';
import { providers, upstreamModels } from '@/db/schemas';
import { createTestApp } from '@tests/support/test-app';
import { deleteAllUpstreamData } from '@tests/support/upstream';

describe('Seeding the Plan Coverage of the WorkBuddy Catalog (e2e)', () => {
  let app: NestNodeApplication;
  let db: Database;
  let seedModule: TestingModule;
  let catalogWorkBuddy: CatalogProvider;

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
    seedModule = await Test.createTestingModule({ imports: [CatalogSeedModule] }).compile();
    await seedModule.init();
    const catalog = await loadCatalog(CATALOG_DIRECTORY);
    const shipped = catalog.find((provider) => provider.slug === 'workbuddy');
    if (!shipped) throw new Error('the Catalog has no WorkBuddy Provider');
    catalogWorkBuddy = shipped;
  });

  afterAll(async () => {
    await seedModule.close();
    await app.close();
  });

  beforeEach(async () => {
    await deleteAllUpstreamData(app);
  });

  function seed() {
    return seedModule.get(CommandBus).execute(new SeedCatalogCommand([catalogWorkBuddy]));
  }

  async function providerId(): Promise<string> {
    const [provider] = await db
      .select({ id: providers.id })
      .from(providers)
      .where(eq(providers.slug, 'workbuddy'));
    if (!provider) throw new Error('the seeded Catalog has no WorkBuddy Provider');
    return provider.id;
  }

  async function coverageOf(upstreamModelId: string): Promise<string[] | null> {
    const [model] = await db
      .select({ planCoverage: upstreamModels.planCoverage })
      .from(upstreamModels)
      .where(
        and(
          eq(upstreamModels.providerId, await providerId()),
          eq(upstreamModels.upstreamModelId, upstreamModelId),
        ),
      );
    if (!model) throw new Error(`the seeded Catalog has no Upstream Model ${upstreamModelId}`);
    return model.planCoverage;
  }

  it('writes the Pro Only models the file covers and leaves the others unknown', async () => {
    await seed();

    expect(await coverageOf('gpt-6-astra')).toEqual(['pro']);
    expect(await coverageOf('kimi-k3.1-pro')).toEqual(['pro']);
    expect(await coverageOf('glm-5.3')).toBeNull();
    expect(await coverageOf('max-model')).toBeNull();
  });

  it('refreshes known effort levels and clears stale ones when reseeded', async () => {
    await seed();
    const id = await providerId();
    await db
      .update(upstreamModels)
      .set({ reasoning: { efforts: ['low'] } })
      .where(eq(upstreamModels.providerId, id));
    await seed();
    const rows = await db
      .select({ id: upstreamModels.upstreamModelId, reasoning: upstreamModels.reasoning })
      .from(upstreamModels)
      .where(eq(upstreamModels.providerId, id));
    expect(rows.filter((row) => row.reasoning)).toHaveLength(17);
    expect(rows).toContainEqual({
      id: 'deepseek-v4.1-flash',
      reasoning: { efforts: ['low', 'high', 'max'], defaultEffort: 'high' },
    });
    expect(rows).toContainEqual({ id: 'kimi-k3', reasoning: { efforts: ['medium'] } });
    expect(rows).toContainEqual({ id: 'max-model', reasoning: null });
  });

  it('keeps Plan Coverage a reader or an operator already set', async () => {
    await seed();
    await db
      .update(upstreamModels)
      .set({ planCoverage: ['free'] })
      .where(
        and(
          eq(upstreamModels.providerId, await providerId()),
          eq(upstreamModels.upstreamModelId, 'gpt-6-astra'),
        ),
      );

    await seed();

    expect(await coverageOf('gpt-6-astra')).toEqual(['free']);
  });
});
