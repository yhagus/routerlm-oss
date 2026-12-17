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

const QUOTA_READER_MIGRATION_SUFFIX = '_give_openai_codex_its_quota_reader';
const SEEDED_QUIRKS = { alwaysStreams: true };

describe('OpenAI Codex quota reader migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(QUOTA_READER_MIGRATION_SUFFIX);
  });

  beforeEach(async () => {
    databaseUrl = await createEmptyDatabase(serverUrl, 'openai_codex_quota_reader');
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

  async function insertSeededCodex(): Promise<void> {
    await pool.query(
      `insert into providers (slug, name, protocol, base_url, auth_style, is_from_catalog, quirks)
       values ('openai-codex', 'OpenAI Codex', 'openai-responses',
               'https://chatgpt.com/backend-api/codex', 'bearer', true, $1)`,
      [SEEDED_QUIRKS],
    );
  }

  async function migrateToLatest(): Promise<void> {
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });
  }

  async function readCodex() {
    const { rows } = await pool.query<{ quota_reader: string | null; quirks: unknown }>(
      `select quota_reader, quirks from providers where slug = 'openai-codex'`,
    );
    return rows[0];
  }

  it('retires the legacy quota reader and keeps its Exhausted error type', async () => {
    await insertSeededCodex();

    await migrateToLatest();

    expect(await readCodex()).toEqual({
      quota_reader: null,
      quirks: { ...SEEDED_QUIRKS, exhaustedErrorCodes: ['usage_limit_reached'] },
    });
  });

  it('moves existing Codex logins to public Responses and requires reauthorization', async () => {
    await insertSeededCodex();
    const previous = await copyMigrationsBefore('_chatgpt_dynamic_registration');
    try {
      await migrate(drizzle({ client: pool, relations }), { migrationsFolder: previous });
    } finally {
      await rm(previous, { recursive: true, force: true });
    }
    await insertFixtureOwner(pool);
    await pool.query(
      `update providers set oauth_login='{"flow":"openai-codex","issuer":"https://auth.openai.com","clientId":"legacy","cliVersion":"old"}' where slug='openai-codex'`,
    );
    await pool.query(`insert into provider_accounts (provider_id,user_id,name,credential_kind,oauth_device_id,oauth_encrypted_access_token,oauth_encrypted_refresh_token)
      select p.id,u.id,'legacy','oauth-login','device','encrypted','encrypted' from providers p cross join users u where p.slug='openai-codex' limit 1`);
    await migrateToLatest();
    const result = await pool.query(
      `select p.oauth_login,p.endpoints,a.is_enabled,a.oauth_registration from providers p join provider_accounts a on a.provider_id=p.id where p.slug='openai-codex'`,
    );
    expect(result.rows).toEqual([
      {
        oauth_login: { flow: 'openai-codex', issuer: 'https://auth.openai.com' },
        endpoints: [
          { kind: 'chat', protocol: 'openai-responses', baseUrl: 'https://api.openai.com/v1' },
        ],
        is_enabled: false,
        oauth_registration: null,
      },
    ]);
  });

  it('keeps Exhausted error codes an operator already set', async () => {
    await insertSeededCodex();
    await pool.query(
      `update providers set quirks = '{"exhaustedErrorCodes":["custom"]}' where slug = 'openai-codex'`,
    );

    await migrateToLatest();

    expect(await readCodex()).toEqual({
      quota_reader: null,
      quirks: { exhaustedErrorCodes: ['custom'] },
    });
  });
});
