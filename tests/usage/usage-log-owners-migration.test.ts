import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const USAGE_LOG_OWNERS_MIGRATION_SUFFIX = '_usage_log_owners';
const REVOKED_KEY_ID = '00000000-0000-4000-8000-000000000001';

describe('Usage Log owners migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(USAGE_LOG_OWNERS_MIGRATION_SUFFIX);
    databaseUrl = await createEmptyDatabase(serverUrl, 'usage_log_owners');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterAll(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  async function userIdOf(email: string): Promise<string> {
    const { rows } = await pool.query('select id from users where email = $1', [email]);
    return rows[0].id;
  }

  async function insertUsageLog(label: string, apiKeyId: string | null, userId: string | null) {
    await pool.query(
      `insert into usage_logs (created_at, api_key_name, api_key_id, user_id, client_protocol,
         is_streamed, http_status, request_bytes, response_bytes, duration_ms, attempt_count)
       values (now(), $1, $2, $3, 'openai-chat', false, 200, 1, 1, 1, 1)`,
      [label, apiKeyId, userId],
    );
  }

  it("gives each Usage Log without a User its API Key's owner, else the earliest Maintainer", async () => {
    await pool.query(
      `insert into users (email, password_hash, role, created_at) values
         ('ada@example.com', 'hash', 'maintainer', '2026-01-01'),
         ('grace@example.com', 'hash', 'tenant', '2026-02-01')`,
    );
    const adaId = await userIdOf('ada@example.com');
    const graceId = await userIdOf('grace@example.com');
    const { rows } = await pool.query(
      `insert into api_keys (name, key_id, hash, user_id) values ('CI', 'ci', 'hash-ci', $1)
       returning id`,
      [graceId],
    );
    await insertUsageLog('grace key', rows[0].id, null);
    await insertUsageLog('revoked key', REVOKED_KEY_ID, null);
    await insertUsageLog('grace playground', null, graceId);

    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });

    const owners = await pool.query(
      'select api_key_name as label, user_id as "userId" from usage_logs order by api_key_name',
    );
    expect(owners.rows).toEqual([
      { label: 'grace key', userId: graceId },
      { label: 'grace playground', userId: graceId },
      { label: 'revoked key', userId: adaId },
    ]);
  });
});
