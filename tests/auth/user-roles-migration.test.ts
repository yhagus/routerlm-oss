import { rm } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { relations } from '@/db/schemas/relations';
import { createEmptyDatabase, dropDatabase } from '@tests/support/isolated-database';
import { copyMigrationsBefore, MIGRATIONS_FOLDER } from '@tests/support/migrations';

const USER_ROLES_MIGRATION_SUFFIX = '_user_roles';

describe('User roles migration (e2e)', () => {
  const serverUrl = process.env.DATABASE_URL ?? '';
  let migrationsBefore: string;
  let databaseUrl: string;
  let pool: Pool;

  beforeAll(async () => {
    migrationsBefore = await copyMigrationsBefore(USER_ROLES_MIGRATION_SUFFIX);
    databaseUrl = await createEmptyDatabase(serverUrl, 'user_roles');
    pool = new Pool({ connectionString: databaseUrl });
    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: migrationsBefore });
  });

  afterAll(async () => {
    await pool.end();
    await dropDatabase(serverUrl, databaseUrl);
    await rm(migrationsBefore, { recursive: true, force: true });
  });

  it('makes the earliest existing User the Maintainer and every other User a Tenant', async () => {
    await pool.query(
      `insert into users (email, password_hash, created_at) values
         ('grace@example.com', 'hash', '2026-02-01'),
         ('ada@example.com', 'hash', '2026-01-01'),
         ('linus@example.com', 'hash', '2026-03-01')`,
    );

    await migrate(drizzle({ client: pool, relations }), { migrationsFolder: MIGRATIONS_FOLDER });

    const profiles = await pool.query(
      'select brand_name,brand_slug,language,must_change_password from companies join user_preferences using(user_id) order by brand_name',
    );
    expect(profiles.rows).toEqual(
      ['ada', 'grace', 'linus'].map((brand_name) => ({
        brand_name,
        brand_slug: null,
        language: 'en',
        must_change_password: false,
      })),
    );
    const roles = await pool.query('select email, role from users order by email');
    expect(roles.rows).toEqual([
      { email: 'ada@example.com', role: 'maintainer' },
      { email: 'grace@example.com', role: 'tenant' },
      { email: 'linus@example.com', role: 'tenant' },
    ]);
  });
});
