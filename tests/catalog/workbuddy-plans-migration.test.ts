import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import {
  copyMigrationsBefore,
  insertFixtureOwner,
  MIGRATIONS_FOLDER,
} from '@tests/support/migrations';

const MIGRATION_SUFFIX = '_workbuddy_plans_and_quota_reader';
const ENDPOINTS = [
  { kind: 'chat', protocol: 'openai-chat', baseUrl: 'https://www.workbuddy.ai/v2' },
];

describe('WorkBuddy Plans and quota reader migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(MIGRATION_SUFFIX);
  });

  beforeEach(async () => {
    databaseUrl = await createEmptyDatabase(serverUrl, 'workbuddy_plans');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterEach(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
  });

  afterAll(async () => {
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  async function insertSeededWorkBuddy(): Promise<{ providerId: string }> {
    const provider = await pool.query<{ id: string }>(
      `insert into providers (slug, name, endpoints, auth_style, quirks, is_from_catalog)
       values ('workbuddy', 'WorkBuddy', $1, 'bearer', $2, true)
       returning id`,
      [
        JSON.stringify(ENDPOINTS),
        JSON.stringify({ alwaysStreams: true, exhaustedErrorCodes: [14018, 402] }),
      ],
    );
    const providerId = provider.rows[0].id;
    await pool.query(
      `insert into upstream_models (provider_id, upstream_model_id, name, context_size)
       values ($1, 'gpt-6-astra', 'GPT-6-Astra', 1000000),
              ($1, 'glm-5.3', 'GLM-5.3', 1000000)`,
      [providerId],
    );
    await insertFixtureOwner(pool);
    await pool.query(
      `insert into provider_accounts (provider_id, name, credential_kind, encrypted_key, plan_choice)
       values ($1, 'Primary', 'api-key', 'encrypted-key', 'none')`,
      [providerId],
    );
    return { providerId };
  }

  async function migrateToLatest(): Promise<void> {
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });
  }

  async function readProvider(): Promise<unknown> {
    const { rows } = await pool.query(
      `select plans, allows_no_plan, quota_reader, quirks
       from providers where slug = 'workbuddy'`,
    );
    return rows[0];
  }

  async function readCoverage(): Promise<Record<string, string[] | null>> {
    const { rows } = await pool.query<{
      upstream_model_id: string;
      plan_coverage: string[] | null;
    }>(
      `select upstream_model_id, plan_coverage
       from upstream_models
       order by upstream_model_id`,
    );
    return Object.fromEntries(rows.map((row) => [row.upstream_model_id, row.plan_coverage]));
  }

  async function readPlanChoice(): Promise<string> {
    const { rows } = await pool.query<{ plan_choice: string }>(
      `select plan_choice from provider_accounts`,
    );
    return rows[0].plan_choice;
  }

  it('gives a seeded WorkBuddy Provider its Plans, quota reader and Pro Only coverage', async () => {
    await insertSeededWorkBuddy();

    await migrateToLatest();

    expect(await readProvider()).toEqual({
      plans: [
        { value: 'free', name: 'Free' },
        { value: 'pro', name: 'Pro' },
      ],
      allows_no_plan: false,
      quota_reader: 'workbuddy',
      quirks: {
        alwaysStreams: true,
        exhaustedErrorCodes: [14018, 402],
        notInPlanErrorCodes: [11158],
      },
    });
    expect(await readCoverage()).toEqual({
      'glm-5.3': null,
      'gpt-6-astra': ['pro'],
    });
    expect(await readPlanChoice()).toBe('auto');
  });

  it('keeps the Plans, reader, error codes and coverage an operator already set', async () => {
    const { providerId } = await insertSeededWorkBuddy();
    await pool.query(
      `update providers
       set plans = '[{"value":"pro","name":"Pro (mine)"}]'::jsonb,
           allows_no_plan = true,
           quota_reader = 'kimi-code',
           quirks = '{"notInPlanErrorCodes":[99999]}'::jsonb
       where id = $1`,
      [providerId],
    );
    await pool.query(
      `update upstream_models set plan_coverage = '{free}' where upstream_model_id = 'gpt-6-astra'`,
    );

    await migrateToLatest();

    expect(await readProvider()).toEqual({
      plans: [{ value: 'pro', name: 'Pro (mine)' }],
      allows_no_plan: true,
      quota_reader: 'kimi-code',
      quirks: { notInPlanErrorCodes: [99999] },
    });
    expect(await readCoverage()).toEqual({
      'glm-5.3': null,
      'gpt-6-astra': ['free'],
    });
    expect(await readPlanChoice()).toBe('none');
  });
});
