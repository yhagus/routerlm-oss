import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { storedProviderQuirksSchema } from '@/catalog/schemas/catalog.schema';
import { type Database, relations } from '@/db/schemas/relations';
import { providers, upstreamModels } from '@/db/schemas';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';

const runFile = promisify(execFile);
const SEED_TIMEOUT_MS = 30_000;

describe('db:seed script (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let databaseUrl: string;
  let pool: Pool;
  let db: Database;

  beforeAll(async () => {
    databaseUrl = await createEmptyDatabase(serverUrl, 'seed_script');
    pool = new Pool({ connectionString: databaseUrl });
    db = drizzle({ client: pool, relations });
    await migrate(db, { migrationsFolder: './drizzle' });
  });

  afterAll(async () => {
    await pool?.end();
    if (databaseUrl) await dropDatabase(serverUrl, databaseUrl);
  });

  it(
    'seeds a Provider for every default Catalog file',
    async () => {
      await runFile('bun', ['src/seed.ts'], {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        timeout: SEED_TIMEOUT_MS,
      });

      const seeded = await db.select({ slug: providers.slug }).from(providers);
      expect(seeded.map((provider) => provider.slug).sort()).toEqual([
        'alibaba-model-studio-intl',
        'alibaba-token-plan',
        'amazon-bedrock',
        'anthropic',
        'bitdeer-ai',
        'byteplus',
        'cent-ai',
        'clinepass',
        'commandcode',
        'coralbricks',
        'deepseek',
        'experiential-labs',
        'fireworks-ai',
        'fireworks-nexus',
        'freepi',
        'google-ai-plan',
        'google-gemini',
        'hinoki',
        'kimi-code',
        'meta-ai',
        'minimax-api',
        'minimax-m-plan',
        'mistral',
        'moonshot',
        'nous-research',
        'nvidia',
        'openai',
        'openai-codex',
        'opencode-go',
        'opendesign',
        'openrouter',
        'orcarouter',
        'refuseless',
        'river',
        'sakana',
        'stepfun',
        'tencent-tokenhub-intl',
        'tencent-tokenhub-token-plan',
        'tokenharbor',
        'tokenrouter-com',
        'tokenrouter-io',
        'vercel-ai-gateway',
        'vercel-token-pass',
        'vibe-ways',
        'workbuddy',
        'xai',
        'xiaomi-mimo',
        'xiaomi-mimo-token-plan',
        'zai',
        'zai-coding-plan',
        'zenmux',
      ]);
    },
    SEED_TIMEOUT_MS,
  );

  it('marks exactly the seventeen AI lab APIs as Official Labs', async () => {
    const flagged = await db
      .select({ slug: providers.slug })
      .from(providers)
      .where(eq(providers.officialLab, true));

    expect(flagged.map((provider) => provider.slug).sort()).toEqual([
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
    ]);
  });

  it('limits both Vercel Token Pass Plans to the featured AI Gateway models', async () => {
    const [gateway, pass] = await db
      .select()
      .from(providers)
      .where(inArray(providers.slug, ['vercel-ai-gateway', 'vercel-token-pass']))
      .orderBy(providers.slug);

    expect(gateway?.plans).toEqual([]);
    expect(pass?.plans.map((plan) => plan.name)).toEqual(['Token Pass', 'Token Pass Plus']);
    expect(pass?.endpoints).toEqual(gateway?.endpoints);

    const models = await db
      .select({ provider: upstreamModels.providerId, model: upstreamModels.upstreamModelId })
      .from(upstreamModels)
      .where(inArray(upstreamModels.providerId, [gateway?.id ?? '', pass?.id ?? '']));
    const ids = (providerId: string | undefined) =>
      models
        .filter((row) => row.provider === providerId)
        .map((row) => row.model)
        .sort();

    const featured = ids(pass?.id);
    expect(featured).toEqual([
      'amazon/ergo-1.0',
      'deepseek/deepseek-v4.1-flash',
      'deepseek/deepseek-v4.1-flash-1017',
      'deepseek/deepseek-v4.1-flash-1214',
      'moonshotai/kimi-k3',
      'moonshotai/kimi-k3.1-pro',
      'zai/glm-5.3',
      'zai/glm-5.3-flash',
    ]);
    expect(ids(gateway?.id)).toEqual(expect.arrayContaining(featured));
    expect(ids(gateway?.id)).toHaveLength(324);
    const paid = storedProviderQuirksSchema.parse(gateway?.quirks).vercelProvidersByModel ?? {};
    const scoped = storedProviderQuirksSchema.parse(pass?.quirks).vercelProvidersByModel;
    expect(Object.keys(paid).sort()).toEqual(featured);
    for (const model of featured) {
      expect(paid[model]).not.toContain('token-pass');
      expect(scoped?.[model]).toEqual(['token-pass']);
    }
  });

  it("seeds TokenRouter.com's models with the Protocols its file lists", async () => {
    const [tokenRouter] = await db
      .select({ id: providers.id })
      .from(providers)
      .where(eq(providers.slug, 'tokenrouter-com'));
    const [claude] = await db
      .select({ protocols: upstreamModels.protocols })
      .from(upstreamModels)
      .where(
        and(
          eq(upstreamModels.providerId, tokenRouter?.id ?? ''),
          eq(upstreamModels.upstreamModelId, 'anthropic/claude-sonnet-5.5'),
        ),
      );

    expect(claude?.protocols).toEqual(['anthropic-messages']);
  });

  it('seeds Kimi Code on api.kimi.com with the context sizes Kimi serves', async () => {
    const [kimiCode] = await db.select().from(providers).where(eq(providers.slug, 'kimi-code'));
    const kimiCodeModels = await db
      .select({ id: upstreamModels.upstreamModelId, contextSize: upstreamModels.contextSize })
      .from(upstreamModels)
      .where(eq(upstreamModels.providerId, kimiCode?.id ?? ''));

    expect(kimiCode?.endpoints).toEqual([
      { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.kimi.com/coding/v1' },
    ]);
    expect(
      Object.fromEntries(kimiCodeModels.map((model) => [model.id, model.contextSize])),
    ).toEqual({
      'k3.1-pro': 1048576,
      'k3.1-pro-highspeed': 1048576,
      k3: 1048576,
      'k3-256k': 262144,
      'kimi-for-coding': 1048576,
      'kimi-for-coding-highspeed': 262144,
    });
  });
  it('seeds OpenAI Codex on the Responses Protocol, accepting only an OAuth Login', async () => {
    const [codex] = await db.select().from(providers).where(eq(providers.slug, 'openai-codex'));
    const [openAi] = await db.select().from(providers).where(eq(providers.slug, 'openai'));
    const codexModels = await db
      .select({ id: upstreamModels.upstreamModelId, contextSize: upstreamModels.contextSize })
      .from(upstreamModels)
      .where(eq(upstreamModels.providerId, codex?.id ?? ''));

    expect(codex).toMatchObject({
      endpoints: [
        {
          kind: 'chat',
          protocol: 'openai-responses',
          baseUrl: 'https://api.openai.com/v1',
        },
      ],
      credentialKinds: ['oauth-login'],
    });
    expect(openAi).toMatchObject({
      endpoints: [{ kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://api.openai.com/v1' }],
      credentialKinds: ['api-key', 'oauth-login'],
    });
    expect(Object.fromEntries(codexModels.map((model) => [model.id, model.contextSize]))).toEqual({
      'gpt-6.2-sol': 872000,
      'gpt-6.3-astra': 872000,
      'gpt-6.2-astra': 872000,
      'gpt-6-astra': 872000,
      'gpt-6.1-sol': 872000,
      'gpt-6.1-terra': 872000,
      'gpt-6-sol': 872000,
      'gpt-6-luna': 872000,
      'gpt-5.6-sol': 872000,
      'gpt-5.6-terra': 872000,
      'gpt-5.6-luna': 872000,
      'gpt-5.5': 272000,
    });
  });

  it('seeds OpenAI and OpenAI Codex with fast and flex Service Tiers priced from the Catalog', async () => {
    const tiered = await db
      .select({
        slug: providers.slug,
        serviceTierValues: providers.serviceTierValues,
        upstreamModelId: upstreamModels.upstreamModelId,
        serviceTiers: upstreamModels.serviceTiers,
        tierPrices: upstreamModels.tierPrices,
      })
      .from(upstreamModels)
      .innerJoin(providers, eq(upstreamModels.providerId, providers.id))
      .where(
        and(
          eq(upstreamModels.upstreamModelId, 'gpt-6-sol'),
          inArray(providers.slug, ['openai', 'openai-codex']),
        ),
      );

    expect(tiered).toHaveLength(2);
    for (const slug of ['openai', 'openai-codex']) {
      expect(tiered.find((row) => row.slug === slug)).toEqual({
        slug,
        serviceTierValues: { fast: 'priority', flex: 'flex' },
        upstreamModelId: 'gpt-6-sol',
        serviceTiers: ['fast', 'flex'],
        tierPrices: {
          fast: { inputPrice: 4, outputPrice: 20, cacheReadPrice: 0.4, cacheWritePrice: 5 },
          flex: { inputPrice: 1, outputPrice: 5, cacheReadPrice: 0.1, cacheWritePrice: 1.25 },
        },
      });
    }
  });

  it('seeds a Provider Verified on the day its file was checked unless its file opts out', async () => {
    const seeded = await db
      .select({
        slug: providers.slug,
        verified: providers.verified,
        verifiedAt: providers.verifiedAt,
      })
      .from(providers)
      .where(inArray(providers.slug, ['deepseek', 'tencent-tokenhub-intl']))
      .orderBy(providers.slug);

    expect(seeded).toEqual([
      { slug: 'deepseek', verified: true, verifiedAt: new Date('2026-11-15T00:00:00Z') },
      { slug: 'tencent-tokenhub-intl', verified: false, verifiedAt: null },
    ]);
  });
});
