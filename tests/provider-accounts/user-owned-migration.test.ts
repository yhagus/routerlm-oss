import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const USER_OWNED_MIGRATION_SUFFIX = '_user_owned_providers_and_accounts';

describe('User-owned Provider Accounts migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(USER_OWNED_MIGRATION_SUFFIX);
    databaseUrl = await createEmptyDatabase(serverUrl, 'user_owned_accounts');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterAll(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  it('gives existing Provider Accounts to the earliest Maintainer and keeps Providers global', async () => {
    await pool.query(
      `insert into users (email, password_hash, role, created_at) values
         ('tenant@example.com', 'hash', 'tenant', '2026-01-01'),
         ('late-maintainer@example.com', 'hash', 'maintainer', '2026-03-01'),
         ('first-maintainer@example.com', 'hash', 'maintainer', '2026-02-01')`,
    );
    await pool.query(
      `insert into providers (slug, name, endpoints, auth_style)
       values ('acme', 'Acme', '[]', 'bearer')`,
    );
    await pool.query(
      `insert into provider_accounts (provider_id, name, encrypted_key)
       select id, 'Vega', 'secret' from providers`,
    );

    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });

    const accounts = await pool.query(
      `select users.email from provider_accounts join users on users.id = provider_accounts.user_id`,
    );
    expect(accounts.rows).toEqual([{ email: 'first-maintainer@example.com' }]);
    const globalProviders = await pool.query('select slug from providers where user_id is null');
    expect(globalProviders.rows).toEqual([{ slug: 'acme' }]);
  });
});
